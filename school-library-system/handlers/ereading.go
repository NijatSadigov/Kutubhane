package handlers

import (
	"sort"
	"strings"

	"github.com/gofiber/fiber/v2"

	"school-library-system/database"
	"school-library-system/models"
)

// The e-reading section of a reader's Oxuma page: which books they can read
// on screen, and where they left off in each.
//
// /ebook/:id/info answers both questions for one book, and cannot be used to
// build this list: the page would have to ask about every holding in the
// catalogue to find the handful it may open. So this asks the other way
// round — start from the books that actually have pages, which is a short
// list, and filter those to the ones this reader may open.
//
// Access is canReadEbook and nothing else. The rule (staff always; a pupil
// when the work is on their shelf) belongs in one place, and a second copy
// here is a second copy to get wrong later.

// EreadingCard is one book in that section.
type EreadingCard struct {
	BookID    uint   `json:"book_id"`
	EditionID *uint  `json:"edition_id"`
	Title     string `json:"title"`
	Author    string `json:"author"`
	CoverURL  string `json:"cover_url"`
	PageCount int    `json:"page_count"`
	// Whether a narration is finished and offered to readers. Draft tracks,
	// which have no page timings yet, are not an audio book.
	HasAudio bool `json:"has_audio"`

	// Where this reader got to. Zero on a book they have not opened, which
	// is what separates the two lists.
	PageSeq int `json:"page_seq"`
	Percent int `json:"percent"`
	// Sorts the continue list; the newest thing you were reading first.
	LastReadAt string `json:"last_read_at,omitempty"`
}

// GetMyEreading lists the e-books this reader may open, split into the ones
// they are part-way through and the ones they have not started.
func GetMyEreading(c *fiber.Ctx) error {
	uid, err := currentUserID(c)
	if err != nil {
		return err
	}
	role, _ := c.Locals("role").(string)
	schoolID, err := callerSchoolID(c)
	if err != nil {
		return c.Status(403).JSON(fiber.Map{"error": "No school for this account"})
	}

	empty := fiber.Map{"continue": []EreadingCard{}, "available": []EreadingCard{}}

	// Only this school's own e-books, and only the ones whose pages finished
	// being made. A PROCESSING edition is a book nobody can open yet.
	var editions []models.DigitalEdition
	if err := database.DB.
		Where("school_id = ? AND status = ?", schoolID, models.DigitalReady).
		Find(&editions).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not load e-books"})
	}
	if len(editions) == 0 {
		return c.JSON(empty)
	}

	bookIDs := make([]uint, 0, len(editions))
	edIDs := make([]uint, 0, len(editions))
	for _, de := range editions {
		bookIDs = append(bookIDs, de.BookID)
		edIDs = append(edIDs, de.ID)
	}

	var books []models.Book
	database.DB.Preload("CatalogEdition.Work.Author").Where("id IN ?", bookIDs).Find(&books)
	byBook := make(map[uint]models.Book, len(books))
	for _, b := range books {
		byBook[b.ID] = b
	}

	// Where this reader is in each, and which have a finished narration.
	// Two queries for the whole list rather than two per book.
	var positions []models.ReadingPosition
	database.DB.Where("user_id = ? AND digital_edition_id IN ?", uid, edIDs).Find(&positions)
	posOf := make(map[uint]models.ReadingPosition, len(positions))
	for _, p := range positions {
		posOf[p.DigitalEditionID] = p
	}

	var audioIDs []uint
	database.DB.Model(&models.AudioTrack{}).
		Where("digital_edition_id IN ? AND status = ?", edIDs, models.AudioReady).
		Distinct().Pluck("digital_edition_id", &audioIDs)
	hasAudio := make(map[uint]bool, len(audioIDs))
	for _, id := range audioIDs {
		hasAudio[id] = true
	}

	going, fresh := []EreadingCard{}, []EreadingCard{}
	for _, de := range editions {
		book, ok := byBook[de.BookID]
		if !ok || !canReadEbook(uid, book, role) {
			continue
		}

		card := EreadingCard{
			BookID:    book.ID,
			EditionID: book.EditionID,
			Title:     strings.TrimSpace(book.Title),
			CoverURL:  book.CoverURL,
			PageCount: de.PageCount,
			HasAudio:  hasAudio[de.ID],
		}
		// The catalogue knows the book better than the holding does: a
		// holding's title is whatever the librarian typed.
		if ce := book.CatalogEdition; ce != nil {
			if ce.Title != "" {
				card.Title = ce.Title
			}
			if ce.CoverURL != "" && card.CoverURL == "" {
				card.CoverURL = ce.CoverURL
			}
			if ce.Work.Author.Name != "" {
				card.Author = ce.Work.Author.Name
			}
		}

		if p, ok := posOf[de.ID]; ok && p.PageSeq > 0 {
			card.PageSeq = p.PageSeq
			if de.PageCount > 0 {
				card.Percent = min(100, p.PageSeq*100/de.PageCount)
			}
			card.LastReadAt = p.UpdatedAt.Format("2006-01-02T15:04:05Z07:00")
			going = append(going, card)
		} else {
			fresh = append(fresh, card)
		}
	}

	// What you were reading most recently first; everything else by title,
	// because there is no better order for a list you have not started.
	sort.SliceStable(going, func(i, j int) bool { return going[i].LastReadAt > going[j].LastReadAt })
	sort.SliceStable(fresh, func(i, j int) bool { return fresh[i].Title < fresh[j].Title })

	return c.JSON(fiber.Map{"continue": going, "available": fresh})
}

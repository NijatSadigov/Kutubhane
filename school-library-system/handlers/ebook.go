package handlers

import (
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"school-library-system/database"
	"school-library-system/models"

	"github.com/gofiber/fiber/v2"
)

// Reading an e-book in the browser.
//
// The honest summary of what this protects against, because it is easy to
// oversell: **nothing here stops a determined person keeping a copy.** A web
// page cannot block a screenshot — no browser gives a page that power, and
// anything claiming to is decoration. Somebody with the file open can
// photograph the screen.
//
// What it does do:
//
//   - the PDF is no longer a public URL. It used to sit under /uploads and was
//     one guess away from anybody at all; now the bytes come through here,
//     which checks who is asking and whether the book is theirs;
//   - the reader never receives a file, only pages drawn onto a canvas, so
//     there is no download button and no "save as";
//   - every page carries the reader's own name, which is the part that
//     actually works. A leaked copy says who leaked it, and that changes
//     behaviour in a way a disabled right-click never has.

// canReadEbook reports whether this reader may open this book.
//
// **The shelf is the whole answer.** An e-book is not lent: there is no copy to
// hand over, no due date and no queue, so a loan is not a thing one can have.
// Putting the book on your shelf *is* how you take it out, and that is
// deliberate rather than a gate left loose.
//
// An earlier version of this also admitted anyone holding the paper copy on
// loan. It was removed: it worked, but it implied an e-book had loans, and a
// reader who borrowed the physical book and then could not find the file would
// have had no way to understand why.
//
// Staff may open one regardless, because they have to be able to check what
// they uploaded.
func canReadEbook(uid uint, book models.Book, role string) bool {
	if role == "librarian" || role == "admin" || role == "manager" || role == "teacher" {
		return true
	}

	// The shelf is keyed on the Work, so a reader who shelved one edition may
	// read the school's copy of the same book.
	if book.EditionID == nil {
		return false
	}
	var ed models.Edition
	if database.DB.First(&ed, *book.EditionID).Error != nil {
		return false
	}
	var shelved int64
	database.DB.Model(&models.ShelfItem{}).
		Where("user_id = ? AND work_id = ?", uid, ed.WorkID).Count(&shelved)
	return shelved > 0
}

// GetEbook streams the file to a reader who is entitled to it.
//
// Inline rather than as an attachment, and with no-store so it does not sit in
// the browser cache as a file afterwards. Neither is a wall; both remove the
// easy ways to end up with a copy without meaning to.
func GetEbook(c *fiber.Ctx) error {
	uid, err := currentUserID(c)
	if err != nil {
		return err
	}
	role, _ := c.Locals("role").(string)

	// The whole PDF is only for the staff who turn it into pages. Readers —
	// teachers included — read the pages (GetEbookPage), so the file itself
	// never reaches anyone who did not upload it.
	if role != "librarian" && role != "admin" && role != "manager" {
		return c.Status(403).JSON(fiber.Map{
			"error": "E-books are read page by page",
			"code":  "PAGES_ONLY"})
	}

	var book models.Book
	if err := database.DB.First(&book, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Book not found"})
	}
	if strings.TrimSpace(book.EBookURL) == "" {
		return c.Status(404).JSON(fiber.Map{"error": "No e-book for this title", "code": "NO_EBOOK"})
	}
	if !canReadEbook(uid, book, role) {
		return c.Status(403).JSON(fiber.Map{
			"error": "Add this book to your shelf to read it",
			"code":  "NOT_YOURS"})
	}

	// The stored value is a URL path like /uploads/ebooks/x.pdf. Resolve it
	// under the uploads directory and refuse anything that climbs out of it —
	// the value is written by a librarian, but a path from a database is still
	// a path, and `..` in one should not reach the rest of the disk.
	rel := strings.TrimPrefix(book.EBookURL, "/")
	clean := filepath.Clean(rel)
	if !strings.HasPrefix(clean, filepath.Clean("uploads/ebooks")) {
		return c.Status(400).JSON(fiber.Map{"error": "Bad e-book path"})
	}
	if _, err := os.Stat(clean); err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "The file is missing", "code": "NO_FILE"})
	}

	c.Set("Content-Type", "application/pdf")
	c.Set("Content-Disposition", `inline; filename="reading"`)
	c.Set("Cache-Control", "no-store, private")
	c.Set("X-Content-Type-Options", "nosniff")
	return c.SendFile(clean)
}

// EbookInfo is what the reading screen needs before it opens anything: whether
// there is an e-book, whether this reader may open it, and the name to stamp
// across every page.
func GetEbookInfo(c *fiber.Ctx) error {
	uid, err := currentUserID(c)
	if err != nil {
		return err
	}
	role, _ := c.Locals("role").(string)

	var book models.Book
	if err := database.DB.Preload("CatalogEdition.Work").First(&book, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Book not found"})
	}

	title := book.Title
	if book.CatalogEdition != nil && book.CatalogEdition.Title != "" {
		title = book.CatalogEdition.Title
	}

	// The book as pages, once a librarian has prepared them. A PDF that has
	// not been turned into pages yet is an e-book nobody can open: has_ebook
	// says there is one, ready says it is not readable yet.
	var de models.DigitalEdition
	found := database.DB.Where("book_id = ?", book.ID).Limit(1).Find(&de).RowsAffected > 0
	ready := found && de.Status == models.DigitalReady
	allowed := ready && canReadEbook(uid, book, role)
	status := ""
	if found {
		status = de.Status
	}

	resp := fiber.Map{
		"book_id":        book.ID,
		"title":          title,
		"has_ebook":      found || strings.TrimSpace(book.EBookURL) != "",
		"has_pdf":        strings.TrimSpace(book.EBookURL) != "",
		"ready":          ready,
		"digital_status": status,
		"allowed":        allowed,
		// The name drawn into every page, said out loud by the reader too: a
		// deterrent nobody knows about deters nobody.
		"watermark": readerName(uid),
	}
	if allowed {
		type pageMeta struct {
			Seq    int    `json:"seq"`
			Label  string `json:"label"`
			Width  int    `json:"width"`
			Height int    `json:"height"`
		}
		pages := []pageMeta{}
		database.DB.Model(&models.DigitalPage{}).Select("seq, label, width, height").
			Where("digital_edition_id = ?", de.ID).Order("seq").Scan(&pages)
		var pos models.ReadingPosition
		database.DB.Where("user_id = ? AND digital_edition_id = ?", uid, de.ID).Limit(1).Find(&pos)
		resp["digital"] = fiber.Map{
			"id": de.ID, "version": de.Version, "page_count": de.PageCount, "pages": pages,
		}
		resp["position"] = pos.PageSeq
		resp["audio"] = readerAudio(uid, de.ID)
	}
	return c.JSON(resp)
}

// LogScreenReading is the e-reader writing the reading diary: the furthest
// page this reader has had open long enough to read. The reader decides what
// counts as read (a page open for 20 seconds) and when to say so (on leaving
// the book, or after ten minutes of nothing happening); this decides what the
// diary makes of it.
//
// **One screen entry per book per day.** The reader reports several times in a
// sitting, and a diary with a row for every report is a diary nobody reads, so
// a report on a day that already has an entry for this book moves that entry's
// page on instead of adding a row. A streak counts days, and pages advanced
// count the furthest page, so neither loses anything by it.
//
// Opening a book and closing it again without getting further is not reading,
// and writes nothing.
//
// Only a pupil keeps a diary. Staff open e-books to check what was uploaded,
// which is not reading, so for them this answers and writes nothing.
func LogScreenReading(c *fiber.Ctx) error {
	uid, err := currentUserID(c)
	if err != nil {
		return err
	}
	role, _ := c.Locals("role").(string)

	// seq is the page reader's page, 1…N in the order of the pages; page is
	// a printed page number, for a caller that already has one. mode
	// "audio" is the audio book turning the pages while the reader listens.
	var req struct {
		Page int    `json:"page"`
		Seq  int    `json:"seq"`
		Mode string `json:"mode"`
	}
	if err := c.BodyParser(&req); err != nil || (req.Page <= 0 && req.Seq <= 0) {
		return c.Status(400).JSON(fiber.Map{"error": "A page is required"})
	}
	source := models.ReadScreen
	if req.Mode == "audio" {
		source = models.ReadAudio
	}

	var book models.Book
	if err := database.DB.Preload("CatalogEdition").First(&book, c.Params("id")).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Book not found"})
	}
	var de models.DigitalEdition
	hasPages := database.DB.Where("book_id = ? AND status = ?", book.ID, models.DigitalReady).Limit(1).Find(&de).RowsAffected > 0
	if !hasPages && strings.TrimSpace(book.EBookURL) == "" {
		return c.Status(404).JSON(fiber.Map{"error": "No e-book for this title", "code": "NO_EBOOK"})
	}
	if !canReadEbook(uid, book, role) {
		return c.Status(403).JSON(fiber.Map{
			"error": "Add this book to your shelf to read it",
			"code":  "NOT_YOURS"})
	}
	// A pupil can only reach here through the shelf, which needs the edition,
	// so a missing one means somebody who keeps no diary.
	if role != "student" || book.EditionID == nil {
		return c.JSON(fiber.Map{"logged": false})
	}

	// The PDF may carry a cover and front matter the printed count does not,
	// so its page numbers can run past the book's. The diary is in the book's
	// pages, so it stops at the last of them.
	page := req.Page
	if req.Seq > 0 {
		if !hasPages {
			return c.Status(400).JSON(fiber.Map{"error": "This e-book has no pages yet"})
		}
		page = printedPage(de.ID, req.Seq)
		if page <= 0 {
			// Still in the cover and front matter: nothing of the book's own
			// pages read yet.
			return c.JSON(fiber.Map{"logged": false})
		}
	}
	pc := book.PageCount
	if book.CatalogEdition != nil && book.CatalogEdition.PageCount > 0 {
		pc = book.CatalogEdition.PageCount
	}
	if pc > 0 && page > pc {
		page = pc
	}

	var last models.ReadingLog
	found := database.DB.
		Where("student_id = ? AND edition_id = ? AND source = ?", uid, *book.EditionID, source).
		Order("created_at desc").Limit(1).Find(&last).RowsAffected > 0

	now := time.Now()
	dayStart := time.Date(now.Year(), now.Month(), now.Day(), 0, 0, 0, 0, now.Location())
	if found && !last.CreatedAt.Before(dayStart) {
		if page > last.Page {
			database.DB.Model(&last).Update("page", page)
			last.Page = page
		}
		return c.JSON(fiber.Map{"logged": true, "entry": last})
	}
	if found && page <= last.Page {
		return c.JSON(fiber.Map{"logged": false})
	}

	entry := models.ReadingLog{
		EditionID: book.EditionID,
		Source:    source,
		StudentID: uid,
		Page:      page,
	}
	if err := database.DB.Create(&entry).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not save entry"})
	}
	return c.JSON(fiber.Map{"logged": true, "entry": entry})
}

// printedPage is the number printed on page seq, or on the nearest page
// before it that has one: a chapter's blank last page is still page 40-odd.
// 0 while still in front matter that has no arabic numbers.
func printedPage(deID uint, seq int) int {
	var labels []string
	database.DB.Model(&models.DigitalPage{}).
		Where("digital_edition_id = ? AND seq <= ?", deID, seq).
		Order("seq desc").Limit(40).Pluck("label", &labels)
	for _, l := range labels {
		if n, err := strconv.Atoi(strings.TrimSpace(l)); err == nil && n > 0 {
			return n
		}
	}
	return 0
}

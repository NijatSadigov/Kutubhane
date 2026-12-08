package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"

	"gorm.io/gorm"

	"school-library-system/catalog"
	"school-library-system/models"
)

// bookRow is one line of the books file. The field names match what
// tools/xlsx_to_books.py writes, which in turn matches the columns of the
// catalogue export — so a file dumped out of one instance can be loaded into
// another without editing.
//
// Everything except the title is optional. A row with no title cannot be
// catalogued at all and is reported by line number rather than dropped, for
// the reason given at catalog.ErrNoTitle: an untitled work becomes the row
// every other untitled import collapses onto.
type bookRow struct {
	Title               string `json:"title"`
	ISBN                string `json:"isbn"`
	CallNo              string `json:"call_no"`
	Language            string `json:"language"`
	CEFRLevel           string `json:"cefr_level"`
	PublicationYear     int    `json:"publication_year"`
	Edition             string `json:"edition"`
	PageCount           int    `json:"page_count"`
	PhysicalDescription string `json:"physical_description"`
	AdditionalNotes     string `json:"additional_notes"`
	Author              string `json:"author"`
	Publisher           string `json:"publisher"`
	Genre               string `json:"genre"`
	Topic               string `json:"topic"`
	Description         string `json:"description"`
	CoverURL            string `json:"cover_url"`

	// How many physical copies the branch holds. Absent or zero is read as
	// one: a catalogued book with no copy cannot be borrowed and shows as
	// unavailable everywhere, which is never what a spreadsheet of holdings
	// meant.
	Copies int `json:"copies"`
}

func (s *seeder) seedCatalogue() error {
	if s.opt.booksSrc == "" {
		// Not an error. The people and the dərslik system are worth seeding on
		// their own, and the catalogue is the part that waits for the
		// librarian's spreadsheet.
		s.loadExistingBooks()
		return nil
	}

	rows, err := readBooks(s.opt.booksSrc)
	if err != nil {
		return err
	}
	if len(rows) == 0 {
		return fmt.Errorf("%s has no books in it", s.opt.booksSrc)
	}

	skipped := []int{}
	for i, r := range rows {
		book, created, err := s.ensureBook(r)
		if err != nil {
			if errors.Is(err, catalog.ErrNoTitle) {
				skipped = append(skipped, i+1)
				continue
			}
			return fmt.Errorf("row %d (%q): %w", i+1, r.Title, err)
		}
		if created {
			s.made("kitab", 1)
		}

		want := r.Copies
		if want < 1 {
			want = 1
		}
		n, err := s.ensureCopies(book, want)
		if err != nil {
			return fmt.Errorf("row %d (%q): copies: %w", i+1, r.Title, err)
		}
		s.made("nüsxə", n)
	}

	if len(skipped) > 0 {
		fmt.Printf("  %d row(s) had no title and were skipped: %v\n", len(skipped), skipped)
	}
	s.loadExistingBooks()
	return nil
}

// loadExistingBooks fills in what the circulation and review stages lend and
// review. They work from everything the branch holds, not only from what this
// run added, so a second run with no -books still produces loans.
func (s *seeder) loadExistingBooks() {
	s.books = nil
	s.copies = nil
	s.tx.Where("branch_id = ?", s.branch.ID).Order("id").Find(&s.books)
	if len(s.books) == 0 {
		return
	}
	ids := make([]uint, 0, len(s.books))
	for _, b := range s.books {
		ids = append(ids, b.ID)
	}
	s.tx.Where("book_id IN ?", ids).Order("id").Find(&s.copies)
}

// ensureBook finds the branch's holding of this book or creates it.
//
// The edition is resolved through catalog.Resolve — the same call the book form
// and the bulk upload make — so a spreadsheet of books another branch already
// stocks collapses onto the editions that exist instead of cataloguing the
// same novel twice. The holding is then matched on branch plus edition, which
// is what makes a second run of the seeder add nothing.
func (s *seeder) ensureBook(r bookRow) (models.Book, bool, error) {
	var book models.Book

	authorID, err := s.ensureBranchAuthor(r.Author)
	if err != nil {
		return book, false, err
	}
	publisherID, err := s.ensureBranchPublisher(r.Publisher)
	if err != nil {
		return book, false, err
	}
	// Genre and topic are recorded twice, and deliberately. The shared Work
	// carries the catalogue's own genre, which is what the reader app's chips
	// and the Discover genre mix are built from; the branch keeps its own list
	// too, which is what the staff catalogue's JANR column reads and what the
	// Kataloq siyahıları settings screen edits. Filling only the first leaves
	// that column showing a dash on every row.
	genreID, err := s.ensureBranchGenre(r.Genre)
	if err != nil {
		return book, false, err
	}
	topicID, err := s.ensureBranchTopic(r.Topic)
	if err != nil {
		return book, false, err
	}

	ed, _, err := catalog.Resolve(s.tx, catalog.EditionInput{
		Title:           r.Title,
		AuthorName:      r.Author,
		PublisherName:   r.Publisher,
		ISBN:            r.ISBN,
		Language:        r.Language,
		EditionLabel:    r.Edition,
		CoverURL:        r.CoverURL,
		CEFRLevel:       r.CEFRLevel,
		PublicationYear: r.PublicationYear,
		PageCount:       r.PageCount,
	})
	if err != nil {
		return book, false, err
	}

	// What the book is and what it is about live on the Work, shared by every
	// branch. Only fill what is missing: another school may have catalogued it
	// more carefully than this spreadsheet does.
	if err := s.enrichWork(ed.WorkID, r); err != nil {
		return book, false, err
	}

	err = s.tx.Where("branch_id = ? AND edition_id = ?", s.branch.ID, ed.ID).First(&book).Error
	if err == nil {
		return book, false, nil
	}
	if err != gorm.ErrRecordNotFound {
		return book, false, err
	}

	book = models.Book{
		BranchID:            s.branch.ID,
		EditionID:           &ed.ID,
		Title:               r.Title,
		CoverURL:            r.CoverURL,
		ISBN:                r.ISBN,
		CallNo:              r.CallNo,
		Language:            r.Language,
		CEFRLevel:           r.CEFRLevel,
		PublicationYear:     r.PublicationYear,
		Edition:             r.Edition,
		PageCount:           r.PageCount,
		PhysicalDescription: r.PhysicalDescription,
		AdditionalNotes:     r.AdditionalNotes,
		AuthorID:            authorID,
		PublisherID:         publisherID,
		GenreID:             genreID,
		TopicID:             topicID,
	}
	if err := s.tx.Create(&book).Error; err != nil {
		return book, false, err
	}
	return book, true, nil
}

func (s *seeder) enrichWork(workID uint, r bookRow) error {
	if workID == 0 {
		return nil
	}
	var w models.Work
	if err := s.tx.First(&w, workID).Error; err != nil {
		return err
	}

	updates := map[string]interface{}{}
	if w.GenreID == nil && r.Genre != "" {
		id, err := catalog.FindOrCreateGenre(s.tx, r.Genre)
		if err != nil {
			return err
		}
		if id != nil {
			updates["genre_id"] = *id
		}
	}
	if w.TopicID == nil && r.Topic != "" {
		id, err := catalog.FindOrCreateTopic(s.tx, r.Topic)
		if err != nil {
			return err
		}
		if id != nil {
			updates["topic_id"] = *id
		}
	}
	if w.Description == "" && r.Description != "" {
		updates["description"] = r.Description
	}
	if len(updates) == 0 {
		return nil
	}
	return s.tx.Model(&models.Work{}).Where("id = ?", w.ID).Updates(updates).Error
}

// ensureCopies brings the branch's holding up to `want` physical copies and
// returns how many it had to make. It never removes one: a spreadsheet saying
// two when the shelf has three is a spreadsheet that is out of date, and
// deleting a copy would take its loan history with it.
func (s *seeder) ensureCopies(book models.Book, want int) (int, error) {
	var have int64
	if err := s.tx.Model(&models.BookCopy{}).Where("book_id = ?", book.ID).Count(&have).Error; err != nil {
		return 0, err
	}

	made := 0
	for i := int(have); i < want; i++ {
		status := s.statuses.copyAvailable
		cond := s.conditionID(book.ID + uint(i))
		c := models.BookCopy{
			BookID: book.ID,
			// Unique by construction, and readable on a label: the holding's
			// id and which copy of it this is.
			TrackingNumber: fmt.Sprintf("K-%05d-%d", book.ID, i+1),
			StatusID:       &status,
			ConditionID:    cond,
		}
		if err := s.tx.Create(&c).Error; err != nil {
			return made, err
		}
		made++
	}
	return made, nil
}

// conditionID spreads copies over the branch's conditions, weighted towards
// the good ones. A shelf where every copy is "Yeni" tells a visitor nothing
// about what the condition column is for; one where a quarter are "Zədəli"
// looks like a library in trouble.
func (s *seeder) conditionID(n uint) *uint {
	if len(s.conditions) == 0 {
		return nil
	}
	weighted := []int{0, 0, 0, 1, 1, 1, 1, 2, 3}
	idx := weighted[n%uint(len(weighted))]
	if idx >= len(s.conditions) {
		idx = len(s.conditions) - 1
	}
	return &s.conditions[idx].ID
}

func (s *seeder) ensureBranchAuthor(name string) (*uint, error) {
	if name == "" {
		return nil, nil
	}
	var a models.Author
	err := s.tx.Where("branch_id = ? AND name = ?", s.branch.ID, name).First(&a).Error
	if err == nil {
		return &a.ID, nil
	}
	if err != gorm.ErrRecordNotFound {
		return nil, err
	}
	a = models.Author{BranchID: s.branch.ID, Name: name}
	if err := s.tx.Create(&a).Error; err != nil {
		return nil, err
	}
	s.made("müəllif", 1)
	return &a.ID, nil
}

func (s *seeder) ensureBranchGenre(name string) (*uint, error) {
	if name == "" {
		return nil, nil
	}
	var g models.Genre
	err := s.tx.Where("branch_id = ? AND name = ?", s.branch.ID, name).First(&g).Error
	if err == nil {
		return &g.ID, nil
	}
	if err != gorm.ErrRecordNotFound {
		return nil, err
	}
	g = models.Genre{BranchID: s.branch.ID, Name: name}
	if err := s.tx.Create(&g).Error; err != nil {
		return nil, err
	}
	s.made("janr", 1)
	return &g.ID, nil
}

func (s *seeder) ensureBranchTopic(name string) (*uint, error) {
	if name == "" {
		return nil, nil
	}
	var t models.Topic
	err := s.tx.Where("branch_id = ? AND name = ?", s.branch.ID, name).First(&t).Error
	if err == nil {
		return &t.ID, nil
	}
	if err != gorm.ErrRecordNotFound {
		return nil, err
	}
	t = models.Topic{BranchID: s.branch.ID, Name: name}
	if err := s.tx.Create(&t).Error; err != nil {
		return nil, err
	}
	s.made("mövzu", 1)
	return &t.ID, nil
}

func (s *seeder) ensureBranchPublisher(name string) (*uint, error) {
	if name == "" {
		return nil, nil
	}
	var p models.Publisher
	err := s.tx.Where("branch_id = ? AND name = ?", s.branch.ID, name).First(&p).Error
	if err == nil {
		return &p.ID, nil
	}
	if err != gorm.ErrRecordNotFound {
		return nil, err
	}
	p = models.Publisher{BranchID: s.branch.ID, Name: name}
	if err := s.tx.Create(&p).Error; err != nil {
		return nil, err
	}
	s.made("nəşriyyat", 1)
	return &p.ID, nil
}

// readBooks accepts either a bare JSON array of rows or an object with a
// "books" key, because both are things a converter naturally writes and
// guessing wrong costs a confusing error at the wrong end of a deploy.
func readBooks(path string) ([]bookRow, error) {
	f, err := os.Open(path)
	if err != nil {
		return nil, err
	}
	defer f.Close()

	raw, err := io.ReadAll(f)
	if err != nil {
		return nil, err
	}

	var rows []bookRow
	if err := json.Unmarshal(raw, &rows); err == nil {
		return rows, nil
	}
	var wrapped struct {
		Books []bookRow `json:"books"`
	}
	if err := json.Unmarshal(raw, &wrapped); err != nil {
		return nil, fmt.Errorf("%s is neither a JSON array of books nor an object with a \"books\" key: %w", path, err)
	}
	return wrapped.Books, nil
}

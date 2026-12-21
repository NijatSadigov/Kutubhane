package handlers

import (
	"math"
	"school-library-system/database"
	"school-library-system/models"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"
)

// currentUserID extracts the authenticated user id from the JWT identity stored
// in c.Locals by the IsAuthenticated middleware.
func currentUserID(c *fiber.Ctx) (uint, error) {
	raw := c.Locals("user_id")
	if raw == nil {
		return 0, fiber.NewError(fiber.StatusUnauthorized, "Unauthenticated")
	}
	switch v := raw.(type) {
	case float64:
		return uint(v), nil
	case int:
		return uint(v), nil
	case uint:
		return v, nil
	}
	return 0, fiber.NewError(fiber.StatusUnauthorized, "Bad identity")
}

// canAccessStudent reports whether the caller may see a given student's reading
// data: the student themselves, a librarian in the same branch, a manager in the
// same school, or an admin. Scope is derived from the JWT identity, never a param.
// requireStudentAccess is the guard every endpoint that returns one student's
// personal data must call. It takes the raw :id path parameter, so handlers
// cannot forget to parse and check it, and returns a ready-to-return fiber
// error when access is refused.
//
// It exists because GetMyLibrary and GetStudentStats originally did no check at
// all: any signed-in student could read another student's loans and reading
// statistics simply by editing the id in the URL.
func requireStudentAccess(c *fiber.Ctx, rawID string) error {
	n, err := strconv.Atoi(rawID)
	if err != nil || n <= 0 {
		return fiber.NewError(fiber.StatusBadRequest, "Invalid student id")
	}
	ok, err := canAccessStudent(c, uint(n))
	if err != nil {
		return fiber.NewError(fiber.StatusUnauthorized, "Unauthorized")
	}
	if !ok {
		return fiber.NewError(fiber.StatusForbidden, "Not allowed to view this student")
	}
	return nil
}

func canAccessStudent(c *fiber.Ctx, studentID uint) (bool, error) {
	uid, err := currentUserID(c)
	if err != nil {
		return false, err
	}
	role, _ := c.Locals("role").(string)

	if role == "admin" {
		return true, nil
	}
	if uid == studentID {
		return true, nil
	}

	var stu models.Student
	if err := database.DB.Where("user_id = ?", studentID).First(&stu).Error; err != nil {
		return false, nil // unknown student — deny
	}

	switch role {
	case "librarian":
		var lib models.Librarian
		if err := database.DB.Where("user_id = ?", uid).First(&lib).Error; err == nil {
			return lib.BranchID == stu.BranchID, nil
		}
	case "manager":
		var mgr models.Manager
		if err := database.DB.Where("user_id = ?", uid).First(&mgr).Error; err == nil {
			return branchInSchool(stu.BranchID, mgr.SchoolID), nil
		}

	case "teacher":
		// A teacher may read the diary of a child in a class they take.
		//
		// Until this case existed a teacher fell through to the deny below,
		// which made the class dashboard a wall of numbers: it could say a
		// pupil had read 949 pages and never show a word they wrote about
		// any of them.
		//
		// "Their class" is resolved exactly as the dashboard resolves it —
		// the classes classroom_teachers gives them, matched against the
		// student's own grade and class_group — so a teacher reaches the
		// children that screen's roster already lists, and not one more.
		// Keying it on students.classroom_id instead would let them through
		// to a different set, since the two representations drift.
		branchID, err := getUserBranchID(c)
		if err != nil || branchID != stu.BranchID {
			return false, nil
		}
		classes, err := teacherClasses(c, branchID)
		if err != nil {
			return false, nil
		}
		group := strings.ToUpper(strings.TrimSpace(stu.ClassGroup))
		for _, cl := range classes {
			if cl.Grade == stu.Grade && cl.Group == group {
				return true, nil
			}
		}
	}
	return false, nil
}

// AddReadingLog records a new reading-diary entry (page reached + optional note)
// for one of the authenticated student's own loans.
func AddReadingLog(c *fiber.Ctx) error {
	uid, err := currentUserID(c)
	if err != nil {
		return err
	}

	type Req struct {
		LoanID uint   `json:"loan_id"`
		Page   int    `json:"page"`
		Note   string `json:"note"`
	}
	var req Req
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid Input"})
	}

	var loan models.Loan
	if err := database.DB.Preload("BookCopy.Book").Preload("BookCopy.Book.CatalogEdition").First(&loan, req.LoanID).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Loan not found"})
	}
	// A diary entry can only be written by the student who holds the loan.
	if loan.StudentID != uid {
		return c.Status(403).JSON(fiber.Map{"error": "This loan is not yours"})
	}

	page := req.Page
	if page < 0 {
		page = 0
	}
	if pc := loan.BookCopy.Book.PageCount; pc > 0 && page > pc {
		page = pc
	}

	loanID := req.LoanID
	entry := models.ReadingLog{
		LoanID:    &loanID,
		EditionID: loan.BookCopy.Book.EditionID,
		Source:    models.ReadPaper,
		StudentID: uid,
		Page:      page,
		Note:      req.Note,
	}
	if err := database.DB.Create(&entry).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not save entry"})
	}
	return c.JSON(entry)
}

// GetLoanReadingLogs returns the diary entries for a single loan, oldest first.
// Visible to the owning student or authorized staff.
func GetLoanReadingLogs(c *fiber.Ctx) error {
	lid, _ := strconv.Atoi(c.Params("loanId"))

	var loan models.Loan
	if err := database.DB.First(&loan, lid).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Loan not found"})
	}
	if ok, err := canAccessStudent(c, loan.StudentID); err != nil {
		return err
	} else if !ok {
		return c.Status(403).JSON(fiber.Map{"error": "Access denied"})
	}

	var logs []models.ReadingLog
	database.DB.Where("loan_id = ?", lid).Order("created_at asc").Find(&logs)
	return c.JSON(logs)
}

// GetStudentReading returns a student's aggregated reading stats plus per-book
// progress and the raw diary entries. Powers both the student's own stats tab and
// the staff (librarian/manager) reader view. Access is scope-checked.
func GetStudentReading(c *fiber.Ctx) error {
	sid, _ := strconv.Atoi(c.Params("id"))
	studentID := uint(sid)

	if ok, err := canAccessStudent(c, studentID); err != nil {
		return err
	} else if !ok {
		return c.Status(403).JSON(fiber.Map{"error": "Access denied"})
	}

	var loans []models.Loan
	database.DB.
		Preload("BookCopy.Book.Genre").Preload("BookCopy.Book.CatalogEdition.Work.Genre").
		Preload("BookCopy.Book.Author").
		Preload("Status").
		Where("student_id = ?", studentID).
		Find(&loans)

	var logs []models.ReadingLog
	database.DB.Where("student_id = ?", studentID).Order("created_at asc").Find(&logs)

	// Aggregate the diary per book. A book is its edition: read on paper or on
	// screen, borrowed once or twice, it is one book, and its progress is the
	// furthest page reached in any of them. Only a holding with no catalogue
	// edition behind it falls back to its loan. readingKey says the same for
	// the SQL side, and the two have to agree.
	type book struct {
		loans     []models.Loan // oldest first
		editionID *uint
		maxPage   int
		minPage   int
		entries   int
		first     time.Time
		last      time.Time
		hasLog    bool
		onScreen  bool
	}
	byKey := map[string]*book{}
	order := []string{}
	get := func(key string) *book {
		b := byKey[key]
		if b == nil {
			b = &book{}
			byKey[key] = b
			order = append(order, key)
		}
		return b
	}
	keyOf := func(editionID, loanID *uint) string {
		switch {
		case editionID != nil:
			return "E" + strconv.FormatUint(uint64(*editionID), 10)
		case loanID != nil:
			return "L" + strconv.FormatUint(uint64(*loanID), 10)
		}
		return ""
	}

	sort.SliceStable(loans, func(i, j int) bool { return loans[i].IssueDate.Before(loans[j].IssueDate) })
	for i := range loans {
		l := loans[i]
		b := get(keyOf(l.BookCopy.Book.EditionID, &l.ID))
		b.loans = append(b.loans, l)
		b.editionID = l.BookCopy.Book.EditionID
	}

	// Editions read on screen, for the title of a book with no loan and of
	// each screen entry in the diary below.
	screenEds := map[uint]models.Edition{}
	var screenIDs []uint
	for _, lg := range logs {
		key := keyOf(lg.EditionID, lg.LoanID)
		if key == "" {
			continue // neither a loan nor an edition: says nothing about any book
		}
		b := get(key)
		if b.editionID == nil {
			b.editionID = lg.EditionID
		}
		if lg.Source == models.ReadScreen && lg.EditionID != nil {
			if !b.onScreen {
				screenIDs = append(screenIDs, *lg.EditionID)
			}
			b.onScreen = true
		}
		if !b.hasLog || lg.Page < b.minPage {
			b.minPage = lg.Page
		}
		if lg.Page > b.maxPage {
			b.maxPage = lg.Page
		}
		if !b.hasLog || lg.CreatedAt.Before(b.first) {
			b.first = lg.CreatedAt
		}
		b.last = lg.CreatedAt
		b.hasLog = true
		b.entries++
	}
	if len(screenIDs) > 0 {
		var eds []models.Edition
		database.DB.Preload("Work.Author").Preload("Work.Genre").Where("id IN ?", screenIDs).Find(&eds)
		for _, e := range eds {
			screenEds[e.ID] = e
		}
	}

	booksRead := 0
	totalPages := 0
	var speedPages float64
	var speedDays float64
	genreCounts := map[string]int{}
	favGenre := ""
	maxG := 0

	type BookProg struct {
		// The latest loan of the book; 0 for a book only ever read on screen.
		LoanID    uint   `json:"loan_id"`
		EditionID *uint  `json:"edition_id"`
		Source    string `json:"source"` // PAPER when there is a loan, else SCREEN
		// Some of it was read on screen, whether or not there is a loan.
		OnScreen    bool   `json:"on_screen"`
		Title       string `json:"title"`
		PageCount   int    `json:"page_count"`
		CurrentPage int    `json:"current_page"`
		Percent     int    `json:"percent"`
		StatusCode  string `json:"status_code"`
	}
	books := []BookProg{}

	days := func(from, to time.Time) float64 {
		d := to.Sub(from).Hours() / 24
		if d < 0.5 {
			d = 0.5
		}
		return d
	}

	for _, key := range order {
		b := byKey[key]
		pc, title, genre, code := 0, "", "", ""
		var returnedLoan *models.Loan
		if n := len(b.loans); n > 0 {
			latest := b.loans[n-1]
			pc = latest.BookCopy.Book.PageCount
			title = latest.BookCopy.Book.Title
			genre = bookGenreName(latest.BookCopy.Book)
			if latest.StatusID != nil {
				code = latest.Status.Code
			}
			for i := range b.loans {
				l := &b.loans[i]
				if l.ReturnDate != nil || (l.StatusID != nil && l.Status.Code == "RETURNED") {
					returnedLoan = l
				}
			}
		} else if b.editionID != nil {
			ed := screenEds[*b.editionID]
			pc, title, genre = ed.PageCount, ed.Title, ed.Work.Genre.Name
			if title == "" {
				title = ed.Work.Title
			}
		}

		current := b.maxPage
		// A returned book with no diary entries is assumed finished — keeps parity
		// with the old "pages read = sum of returned books' page counts" behavior.
		if returnedLoan != nil && current == 0 {
			current = pc
		}
		if pc > 0 && current > pc {
			current = pc
		}
		// Finished: given back, or read to the last page — which is the only
		// way a book read on screen can say so.
		if returnedLoan != nil || (pc > 0 && current >= pc) {
			booksRead++
		}
		totalPages += current

		percent := 0
		if pc > 0 {
			percent = current * 100 / pc
		}

		// Reading speed. With a loan: pages reached over the days since it was
		// first borrowed. Screen only: no issue date to start from, so only the
		// advance between two entries counts. Never logged but given back: the
		// loan's length, as before.
		switch {
		case b.hasLog && len(b.loans) > 0:
			speedPages += float64(current)
			speedDays += days(b.loans[0].IssueDate, b.last)
		case b.hasLog && b.entries > 1 && b.maxPage > b.minPage:
			speedPages += float64(b.maxPage - b.minPage)
			speedDays += days(b.first, b.last)
		case !b.hasLog && returnedLoan != nil && pc > 0:
			end := returnedLoan.IssueDate
			if returnedLoan.ReturnDate != nil {
				end = *returnedLoan.ReturnDate
			}
			speedPages += float64(pc)
			speedDays += days(returnedLoan.IssueDate, end)
		}

		if genre != "" {
			genreCounts[genre]++
			if genreCounts[genre] > maxG {
				maxG = genreCounts[genre]
				favGenre = genre
			}
		}

		prog := BookProg{
			EditionID: b.editionID, Source: models.ReadScreen, OnScreen: b.onScreen,
			Title: title, PageCount: pc, CurrentPage: current, Percent: percent, StatusCode: code,
		}
		if n := len(b.loans); n > 0 {
			prog.LoanID, prog.Source = b.loans[n-1].ID, models.ReadPaper
		}
		books = append(books, prog)
	}

	speed := 0.0
	if speedDays > 0 {
		speed = speedPages / speedDays
	}

	// Which book each entry is about.
	//
	// The entry itself only knows its loan, so the diary screen was printing
	// "reached page 205" as the heading of every row and the reader had no way
	// to tell one book from another — the screen asks for book_title, author
	// and edition_id, and this is where they come from. The loans are already
	// loaded and in hand, so this is a map rather than a second query.
	type bookRef struct {
		title     string
		author    string
		editionID *uint
		cover     string
	}
	refs := map[uint]bookRef{}
	for _, l := range loans {
		// Holding first, then the shared edition behind it — the same order
		// Book's AfterFind and handlers/browse.go use.
		cover := l.BookCopy.Book.CoverURL
		if cover == "" {
			cover = l.BookCopy.Book.CatalogEdition.CoverURL
		}
		refs[l.ID] = bookRef{
			title:     l.BookCopy.Book.Title,
			author:    l.BookCopy.Book.Author.Name,
			editionID: l.BookCopy.Book.EditionID,
			cover:     cover,
		}
	}

	type LogDTO struct {
		ID uint `json:"id"`
		// Null for an entry written by the e-reader.
		LoanID    *uint     `json:"loan_id"`
		Source    string    `json:"source"`
		Page      int       `json:"page"`
		Note      string    `json:"note"`
		CreatedAt time.Time `json:"created_at"`
		BookTitle string    `json:"book_title"`
		Author    string    `json:"author"`
		// A pointer, so a holding with no catalogue edition behind it sends
		// null rather than 0 — the row checks for it before making itself
		// clickable, and /app/book/0 is a page that does not exist.
		EditionID *uint  `json:"edition_id"`
		CoverURL  string `json:"cover_url"`
	}
	logDTOs := []LogDTO{}
	for _, lg := range logs {
		var r bookRef
		if lg.LoanID != nil {
			r = refs[*lg.LoanID]
		} else if lg.EditionID != nil {
			// A screen entry is about the edition itself.
			ed := screenEds[*lg.EditionID]
			r = bookRef{
				title: ed.Title, author: ed.Work.Author.Name,
				editionID: lg.EditionID, cover: ed.CoverURL,
			}
			if r.title == "" {
				r.title = ed.Work.Title
			}
		}
		source := lg.Source
		if source == "" {
			source = models.ReadPaper
		}
		logDTOs = append(logDTOs, LogDTO{
			ID:        lg.ID,
			LoanID:    lg.LoanID,
			Source:    source,
			Page:      lg.Page,
			Note:      lg.Note,
			CreatedAt: lg.CreatedAt,
			BookTitle: r.title,
			Author:    r.author,
			EditionID: r.editionID,
			CoverURL:  r.cover,
		})
	}

	return c.JSON(fiber.Map{
		"books_read":        booksRead,
		"pages_read":        totalPages,
		"reading_speed_ppd": math.Round(speed*10) / 10,
		"favorite_genre":    favGenre,
		"books":             books,
		"logs":              logDTOs,
	})
}

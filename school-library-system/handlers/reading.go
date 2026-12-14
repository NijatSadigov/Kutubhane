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

	// Aggregate the diary entries per book: earliest/latest timestamp and the
	// furthest page reached. A book is a loan on paper and an edition on
	// screen — the same rule readingKey states for the SQL side.
	type agg struct {
		maxPage int
		minPage int
		entries int
		first   time.Time
		last    time.Time
		hasLog  bool
	}
	byLoan := map[uint]*agg{}
	byScreen := map[uint]*agg{} // edition id -> reading on screen
	for _, lg := range logs {
		var a *agg
		switch {
		case lg.LoanID != nil:
			if a = byLoan[*lg.LoanID]; a == nil {
				a = &agg{first: lg.CreatedAt, minPage: lg.Page}
				byLoan[*lg.LoanID] = a
			}
		case lg.EditionID != nil:
			if a = byScreen[*lg.EditionID]; a == nil {
				a = &agg{first: lg.CreatedAt, minPage: lg.Page}
				byScreen[*lg.EditionID] = a
			}
		default:
			continue // neither a loan nor an edition: says nothing about any book
		}
		if lg.Page > a.maxPage {
			a.maxPage = lg.Page
		}
		if lg.Page < a.minPage {
			a.minPage = lg.Page
		}
		if !a.hasLog || lg.CreatedAt.Before(a.first) {
			a.first = lg.CreatedAt
		}
		a.last = lg.CreatedAt
		a.hasLog = true
		a.entries++
	}

	booksRead := 0
	totalPages := 0
	var speedPages float64
	var speedDays float64
	genreCounts := map[string]int{}
	favGenre := ""
	maxG := 0

	type BookProg struct {
		// 0 for a book read on screen, which has no loan.
		LoanID      uint   `json:"loan_id"`
		EditionID   *uint  `json:"edition_id"`
		Source      string `json:"source"`
		Title       string `json:"title"`
		PageCount   int    `json:"page_count"`
		CurrentPage int    `json:"current_page"`
		Percent     int    `json:"percent"`
		StatusCode  string `json:"status_code"`
	}
	books := []BookProg{}

	for _, l := range loans {
		pc := l.BookCopy.Book.PageCount
		code := ""
		if l.StatusID != nil {
			code = l.Status.Code
		}
		returned := l.ReturnDate != nil || code == "RETURNED"

		a := byLoan[l.ID]
		current := 0
		if a != nil {
			current = a.maxPage
		}
		// A returned book with no diary entries is assumed finished — keeps parity
		// with the old "pages read = sum of returned books' page counts" behavior.
		if returned && current == 0 {
			current = pc
		}
		if pc > 0 && current > pc {
			current = pc
		}

		if returned {
			booksRead++
		}
		totalPages += current

		percent := 0
		if pc > 0 {
			percent = current * 100 / pc
		}

		// Reading speed: prefer diary timestamps (pages reached / days since issue);
		// fall back to loan duration for finished books that were never logged.
		if a != nil && a.hasLog {
			days := a.last.Sub(l.IssueDate).Hours() / 24
			if days < 0.5 {
				days = 0.5
			}
			speedPages += float64(current)
			speedDays += days
		} else if returned && pc > 0 {
			end := l.IssueDate
			if l.ReturnDate != nil {
				end = *l.ReturnDate
			}
			days := end.Sub(l.IssueDate).Hours() / 24
			if days < 0.5 {
				days = 0.5
			}
			speedPages += float64(pc)
			speedDays += days
		}

		if g := bookGenreName(l.BookCopy.Book); g != "" {
			genreCounts[g]++
			if genreCounts[g] > maxG {
				maxG = genreCounts[g]
				favGenre = g
			}
		}

		books = append(books, BookProg{
			LoanID:      l.ID,
			EditionID:   l.BookCopy.Book.EditionID,
			Source:      models.ReadPaper,
			Title:       l.BookCopy.Book.Title,
			PageCount:   pc,
			CurrentPage: current,
			Percent:     percent,
			StatusCode:  code,
		})
	}

	// Books read on screen. There is no loan to say a book was finished, so
	// reaching its last page is what does; and no issue date to measure speed
	// from, so only a book logged more than once — an advance between two
	// entries — counts towards it.
	screenEds := map[uint]models.Edition{}
	if len(byScreen) > 0 {
		ids := make([]uint, 0, len(byScreen))
		for id := range byScreen {
			ids = append(ids, id)
		}
		var eds []models.Edition
		database.DB.Preload("Work.Author").Preload("Work.Genre").Where("id IN ?", ids).Find(&eds)
		for _, e := range eds {
			screenEds[e.ID] = e
		}
		// In the order they were started, so the list does not reshuffle
		// between visits the way a map would.
		sort.Slice(ids, func(i, j int) bool { return byScreen[ids[i]].first.Before(byScreen[ids[j]].first) })

		for _, id := range ids {
			a := byScreen[id]
			ed := screenEds[id]
			pc := ed.PageCount
			current := a.maxPage
			if pc > 0 && current > pc {
				current = pc
			}
			if pc > 0 && current >= pc {
				booksRead++
			}
			totalPages += current

			percent := 0
			if pc > 0 {
				percent = current * 100 / pc
			}
			if a.entries > 1 && a.maxPage > a.minPage {
				days := a.last.Sub(a.first).Hours() / 24
				if days < 0.5 {
					days = 0.5
				}
				speedPages += float64(a.maxPage - a.minPage)
				speedDays += days
			}
			if g := ed.Work.Genre.Name; g != "" {
				genreCounts[g]++
				if genreCounts[g] > maxG {
					maxG = genreCounts[g]
					favGenre = g
				}
			}

			title := ed.Title
			if title == "" {
				title = ed.Work.Title
			}
			edID := id
			books = append(books, BookProg{
				EditionID: &edID, Source: models.ReadScreen,
				Title: title, PageCount: pc, CurrentPage: current, Percent: percent,
			})
		}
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

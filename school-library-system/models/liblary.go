package models

import (
	"time"

	"gorm.io/gorm"
)

// ==========================================
// 1. DYNAMIC CATEGORY MODELS (NEW)
// ==========================================
type Publisher struct {
	ID        uint   `json:"id" gorm:"primaryKey"`
	BranchID  uint   `json:"branch_id"`
	Branch    Branch `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	Name      string `json:"name"`
	Location  string `json:"location"`
	BookCount int    `json:"book_count" gorm:"->;-:migration"` // Computed via subquery: read-only, no real column
}

type Author struct {
	ID        uint   `json:"id" gorm:"primaryKey"`
	BranchID  uint   `json:"branch_id"`
	Branch    Branch `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	Name      string `json:"name"`
	BookCount int    `json:"book_count" gorm:"->;-:migration"` // Computed via subquery: read-only, no real column
}

type Topic struct {
	ID        uint   `json:"id" gorm:"primaryKey"`
	BranchID  uint   `json:"branch_id"`
	Branch    Branch `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	Name      string `json:"name"`
	Location  string `json:"location"`
	BookCount int    `json:"book_count" gorm:"->;-:migration"` // Computed via subquery: read-only, no real column
}

type Genre struct {
	ID        uint   `json:"id" gorm:"primaryKey"`
	BranchID  uint   `json:"branch_id"`
	Branch    Branch `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	Name      string `json:"name"`
	Location  string `json:"location"`
	BookCount int    `json:"book_count" gorm:"->;-:migration"` // Computed via subquery: read-only, no real column
}

type Frequency struct {
	ID       uint   `json:"id" gorm:"primaryKey"`
	BranchID uint   `json:"branch_id"`
	Branch   Branch `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	Type     string `json:"type"` // e.g., "Aylık", "Haftalık", "Günlük"
}

type CopyCondition struct {
	ID       uint   `json:"id" gorm:"primaryKey"`
	BranchID uint   `json:"branch_id"`
	Branch   Branch `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	Name     string `json:"name"` // e.g., "Yeni", "Yıpranmış", "Kötü"
}

type CopyStatus struct {
	ID       uint   `json:"id" gorm:"primaryKey"`
	BranchID uint   `json:"branch_id"`
	Branch   Branch `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	Name     string `json:"name"` // UI Name: "Verildi", "Öğrencide", "Müsait" (USER CAN CHANGE THIS)
	Code     string `json:"code"` // Backend Code: "LOANED", "AVAILABLE" (FIXED, HIDDEN)
}

// ==========================================
// 2. UPDATED BOOK & COPY MODELS
// ==========================================

// Book is a branch's HOLDING: its decision to stock a particular Edition, plus
// the local details that are nobody else's business — call number, local
// classification, local notes, a locally uploaded e-book.
//
// The bibliographic facts (title, ISBN, publisher, year, page count, cover) are
// properties of the global Edition, not of the holding. The duplicated columns
// below are retained during the catalog migration and will be dropped once every
// read path goes through Edition; treat Edition as the source of truth.
type Book struct {
	ID       uint   `json:"id" gorm:"primaryKey"`
	BranchID uint   `json:"branch_id"`
	Branch   Branch `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`

	// Link into the global catalog. Nullable only while the backfill runs; every
	// holding is expected to carry one afterwards.
	EditionID      *uint    `json:"edition_id" gorm:"index"`
	CatalogEdition *Edition `json:"catalog_edition,omitempty" gorm:"foreignKey:EditionID"`

	// Basic Info
	Title               string `json:"title"`
	CoverURL            string `json:"cover_url"`
	ISBN                string `json:"isbn"`
	CallNo              string `json:"call_no"`
	Language            string `json:"language"`
	CEFRLevel           string `json:"cefr_level"`
	PublicationYear     int    `json:"publication_year"`
	Edition             string `json:"edition"`
	PageCount           int    `json:"page_count"`
	PhysicalDescription string `json:"physical_description"`
	AdditionalNotes     string `json:"additional_notes"`

	// E-Book Data
	HasEBook bool   `json:"has_ebook" gorm:"default:false"`
	EBookURL string `json:"ebook_url"`

	// Foreign Keys for Dynamic Categories (Pointers used so they can be nullable if missing)
	AuthorID    *uint `json:"author_id"`
	PublisherID *uint `json:"publisher_id"`
	TopicID     *uint `json:"topic_id"`
	GenreID     *uint `json:"genre_id"`
	FrequencyID *uint `json:"frequency_id"`

	// Relationships to load full category data automatically
	Author    Author    `json:"author" gorm:"foreignKey:AuthorID"`
	Publisher Publisher `json:"publisher" gorm:"foreignKey:PublisherID"`
	Topic     Topic     `json:"topic" gorm:"foreignKey:TopicID"`
	Genre     Genre     `json:"genre" gorm:"foreignKey:GenreID"`
	Frequency Frequency `json:"frequency" gorm:"foreignKey:FrequencyID"`

	// One-to-Many
	Copies []BookCopy `json:"copies,omitempty" gorm:"foreignKey:BookID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
}

// AfterFind makes the shared catalogue authoritative for a holding's
// bibliographic facts.
//
// Book duplicates Title, ISBN, Language, CEFRLevel, PublicationYear, Edition,
// PageCount and CoverURL from its Edition — columns that predate the
// Work/Edition split and were filled once, at write time, by
// applyEditionToBook. That made them a copy that could never be corrected: fix
// a title in the shared catalogue and every branch already holding the book
// kept the old spelling for ever.
//
// So whenever the edition has been loaded alongside the holding, its values win
// — for the Go code that reads Book.Title and for the JSON that carries
// book.title to 49 places in the reader and staff apps alike. Where the edition
// was not preloaded the stored column still answers, which is exactly the old
// behaviour rather than a blank.
//
// The columns themselves are the next step; see TODO.md. Nothing should write
// them by hand in the meantime.
func (b *Book) AfterFind(*gorm.DB) error {
	e := b.CatalogEdition
	if e == nil {
		return nil
	}
	if e.Title != "" {
		b.Title = e.Title
	}
	if e.ISBN13 != "" {
		b.ISBN = e.ISBN13
	}
	if e.Language != "" {
		b.Language = e.Language
	}
	if e.CEFRLevel != "" {
		b.CEFRLevel = e.CEFRLevel
	}
	if e.EditionLabel != "" {
		b.Edition = e.EditionLabel
	}
	if e.PublicationYear > 0 {
		b.PublicationYear = e.PublicationYear
	}
	if e.PageCount > 0 {
		b.PageCount = e.PageCount
	}
	// A branch may have uploaded its own cover; only fill a missing one.
	if b.CoverURL == "" && e.CoverURL != "" {
		b.CoverURL = e.CoverURL
	}
	return nil
}

type BookCopy struct {
	ID             uint   `json:"id" gorm:"primaryKey"` // Auto-increment DB ID
	BookID         uint   `json:"book_id"`
	TrackingNumber string `json:"tracking_number"` // <-- NEW: The physical label/barcode the librarian uses

	// Foreign Keys for Dynamic Conditions and Statuses
	ConditionID *uint `json:"condition_id"`
	StatusID    *uint `json:"status_id"`

	Condition CopyCondition `json:"condition" gorm:"foreignKey:ConditionID"`
	Status    CopyStatus    `json:"status" gorm:"foreignKey:StatusID"`

	Book Book `json:"book" gorm:"foreignKey:BookID"`
}

// ==========================================
// 3. UPDATED LOAN & RESERVATION MODELS
// ==========================================

type Loan struct {
	ID         uint `json:"id" gorm:"primaryKey"`
	StudentID  uint `json:"student_id"`
	BookCopyID uint `json:"book_copy_id"`

	Student  Student  `json:"student" gorm:"foreignKey:StudentID"`
	BookCopy BookCopy `json:"book_copy" gorm:"foreignKey:BookCopyID"`

	IssueDate  time.Time  `json:"issue_date"`
	DueDate    time.Time  `json:"due_date"`
	ReturnDate *time.Time `json:"return_date"`

	// Dynamic Status
	StatusID *uint      `json:"status_id"`
	Status   LoanStatus `json:"status" gorm:"foreignKey:StatusID"`

	Description string `json:"description"`
}

type Reservation struct {
	ID         uint `json:"id" gorm:"primaryKey"`
	StudentID  uint `json:"student_id"`
	BookCopyID uint `json:"book_copy_id"`

	Student  Student  `json:"student" gorm:"foreignKey:StudentID"`
	BookCopy BookCopy `json:"book_copy" gorm:"foreignKey:BookCopyID"`

	RequestDate time.Time `json:"request_date"`

	// Pickup window: the student's chosen number of days to collect the book, and
	// the concrete deadline set when the reservation is approved. Past the deadline
	// an approved reservation expires and its copy is freed.
	PickupDays     int        `json:"pickup_days"`
	PickupDeadline *time.Time `json:"pickup_deadline"`

	// How long the student asked to keep the book. Carried from the request
	// through to the loan's due date, so a reader who said "I need three weeks"
	// gets three weeks rather than whatever the desk happened to click. Capped
	// by the branch's MaxLoanDays.
	LoanDays int `json:"loan_days"`

	// Dynamic Status
	StatusID *uint             `json:"status_id"`
	Status   ReservationStatus `json:"status" gorm:"foreignKey:StatusID"`

	Description string `json:"description"`
}

type LoanStatus struct {
	ID       uint   `json:"id" gorm:"primaryKey"`
	BranchID uint   `json:"branch_id"`
	Branch   Branch `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	Name     string `json:"name"`
	Code     string `json:"code"` // "ACTIVE", "RETURNED", "OVERDUE"
}

type ReservationStatus struct {
	ID       uint   `json:"id" gorm:"primaryKey"`
	BranchID uint   `json:"branch_id"`
	Branch   Branch `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	Name     string `json:"name"`
	Code     string `json:"code"` // "PENDING", "APPROVED", "REJECTED", "COMPLETED"
}

// BookRequest is a student's request for a book the library does not have. It is
// free-text (title + author, optional note), branch-scoped, and worked by
// librarians/managers who fulfill or reject it. Status is a plain code, not one of
// the dynamic branch status tables.
type BookRequest struct {
	ID        uint      `json:"id" gorm:"primaryKey"`
	StudentID uint      `json:"student_id"`
	Student   Student   `json:"student" gorm:"foreignKey:StudentID"`
	BranchID  uint      `json:"branch_id"`
	Branch    Branch    `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	Title     string    `json:"title"`
	Author    string    `json:"author"`
	Note      string    `json:"note"`
	Status    string    `json:"status" gorm:"default:PENDING"` // PENDING, FULFILLED, REJECTED
	CreatedAt time.Time `json:"created_at"`
}

// ReadingLog is one entry in a student's reading diary: the page they had reached
// in a book at a moment in time, plus an optional note. A book's reading speed
// (pages/day) is derived from the timestamps across its entries.
//
// There is one diary, whatever the book was read on. A paper entry hangs off
// the loan of the copy in the reader's hands; a screen entry, written by the
// e-reader, has no loan at all, because an e-book is not lent (see
// canReadEbook). What every entry does have is the edition, so a book read on
// screen still counts — towards pages, streaks, the class roster, and the
// assignments that will be completed from this diary.
//
// "One book" for progress is still one loan on paper and one edition on
// screen: readingKey in handlers/reading_key.go is the single definition, and
// every query that groups entries by book uses it.
type ReadingLog struct {
	ID uint `json:"id" gorm:"primaryKey"`
	// Nil for a screen entry. The cascade still holds for paper ones: a loan
	// deleted takes its diary with it, as before.
	LoanID *uint `json:"loan_id"`
	Loan   Loan  `json:"-" gorm:"foreignKey:LoanID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	// The catalogue edition the entry is about. Set on every new entry; an old
	// paper entry is given its loan's edition on boot (BackfillReadingLogEditions).
	// Nil only where the borrowed holding has no catalogue edition behind it.
	EditionID *uint     `json:"edition_id" gorm:"index"`
	Source    string    `json:"source" gorm:"default:PAPER;index"` // ReadPaper, ReadScreen or ReadAudio
	StudentID uint      `json:"student_id"`                        // denormalized (= Student.UserID) for per-student queries
	Page      int       `json:"page"`                              // current page reached at this update
	Note      string    `json:"note"`                              // optional reflection on the reading
	CreatedAt time.Time `json:"created_at"`
}

// Where a diary entry's reading happened. The default is paper, which is what
// every entry written before the e-reader could log was.
const (
	ReadPaper  = "PAPER"
	ReadScreen = "SCREEN"
	// Listened to in the e-reader's audio book: the reader turned the pages,
	// the narrator read them.
	ReadAudio = "AUDIO"
)

// RegistrationToken is a branch-scoped invite that students use to self-register
// instead of typing a branch id. It carries an expiry and can be revoked — much
// like an API token.
//
// It also carries the class the link is for. The sign-up form deliberately does
// not ask a child for their class: thirty children typing it produce "7A",
// "7-A" and "7 A", and the class-against-class standings then group by three
// different strings. One link per class instead, so the class is right by
// construction. Grade 0 with an empty ClassGroup means the link does not set a
// class, which is what a general "anyone at this branch" link wants.
type RegistrationToken struct {
	ID         uint      `json:"id" gorm:"primaryKey"`
	BranchID   uint      `json:"branch_id"`
	Branch     Branch    `json:"branch" gorm:"foreignKey:BranchID;constraint:OnUpdate:CASCADE,OnDelete:CASCADE;"`
	Token      string    `json:"token" gorm:"uniqueIndex"`
	Label      string    `json:"label"` // optional note, e.g. "7-A sınıfı 2024"
	Grade      int       `json:"grade"`
	ClassGroup string    `json:"class_group"`
	ExpiresAt  time.Time `json:"expires_at"`
	Revoked    bool      `json:"revoked" gorm:"default:false"`
	UseCount   int       `json:"use_count" gorm:"default:0"`
	CreatedAt  time.Time `json:"created_at"`
}

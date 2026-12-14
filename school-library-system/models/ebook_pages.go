package models

import (
	"time"

	"gorm.io/gorm"
)

// An e-book stored as pages, so the book itself never leaves the server.
//
// The old e-book was a PDF that the reader downloaded whole and drew in the
// browser. Whoever opened the browser's developer tools could save that file,
// and then the school's copy was everybody's. Here the PDF is turned into one
// picture per page when it is uploaded, and a reader is only ever sent the
// picture of the page in front of them, with their own name drawn into it on
// the server.
//
// The words come out of the PDF too, with where each one sits on its page.
// The text stays on the server: it is what the audio is lined up against and
// what a search would look in. The reader is sent only the boxes, which is
// enough to snap a highlighter to whole words and to light up the word being
// read aloud, and not enough to copy anything.
//
// Positions are fractions of the page, 0 to 1, never pixels. A mark made on a
// phone has to land on the same word on a laptop at any zoom.

// DigitalEdition is one holding's e-book, as pages. One per Book: the holding
// is what a school uploaded and what canReadEbook already decides access by, so
// a book licensed to one school stays in that school.
type DigitalEdition struct {
	ID       uint `json:"id" gorm:"primaryKey"`
	BookID   uint `json:"book_id" gorm:"uniqueIndex"`
	SchoolID uint `json:"school_id" gorm:"index"`
	// The catalogue edition, for the reading diary. Copied from the Book when
	// the pages are made.
	EditionID *uint `json:"edition_id" gorm:"index"`

	// PROCESSING while pages are still arriving, READY once every one has.
	Status    string `json:"status" gorm:"default:PROCESSING"`
	PageCount int    `json:"page_count"`
	// Goes up on every new upload, so a page a browser kept from the old one
	// is never shown for the new one.
	Version int `json:"version" gorm:"default:1"`

	CreatedBy uint      `json:"created_by"`
	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

const (
	DigitalProcessing = "PROCESSING"
	DigitalReady      = "READY"
)

// DigitalPage is one page of a DigitalEdition.
type DigitalPage struct {
	ID               uint `json:"id" gorm:"primaryKey"`
	DigitalEditionID uint `json:"digital_edition_id" gorm:"uniqueIndex:idx_digital_page"`
	Seq              int  `json:"seq" gorm:"uniqueIndex:idx_digital_page"` // 1…N, the PDF's order

	// The number printed on the page: "12", "vii", or "" for a cover or a
	// blank. The diary logs this, not Seq, so a PDF that opens with six pages
	// of front matter still has page 12 on page 12.
	Label string `json:"label"`

	// The picture, a JPEG under the private uploads folder. Never served as
	// a file: the reader gets it through GetEbookPage, watermarked.
	ImagePath string `json:"-"`
	Width     int    `json:"width"`
	Height    int    `json:"height"`

	// The page's words, separated by single spaces, so word i of Text is box
	// i of Words. Server only.
	Text string `json:"-" gorm:"type:text"`
	// JSON: [[x, y, w, h], …], each a fraction of the page. Sent to the
	// reader; empty for a scanned page with no text in it.
	Words string `json:"-" gorm:"type:text"`
}

// Annotation is a reader's own mark on a page: a highlight, a pen stroke, a
// note or a bookmark. Private, like Note — nobody else sees them.
type Annotation struct {
	ID               uint `json:"id" gorm:"primaryKey"`
	UserID           uint `json:"-" gorm:"index:idx_annotation_book;uniqueIndex:idx_annotation_client"`
	DigitalEditionID uint `json:"digital_edition_id" gorm:"index:idx_annotation_book"`
	PageSeq          int  `json:"page_seq"`

	Kind  string `json:"kind"`  // AnnHighlight, AnnPen, AnnNote or AnnBookmark
	Color string `json:"color"` // a CSS colour
	// JSON, depending on Kind, positions as fractions of the page:
	//   HIGHLIGHT {"words": [12, 13, 14]} or, on a page with no words,
	//             {"rects": [[x, y, w, h], …]}
	//   PEN       {"width": 0.004, "strokes": [[x1, y1, x2, y2, …], …]}
	//   NOTE      {"x": 0.81, "y": 0.32}
	//   BOOKMARK  {}
	Data string `json:"data" gorm:"type:text"`
	Text string `json:"text"` // a note's words

	// Made by the device that drew the mark. Saving the same mark twice — a
	// retry after a dropped connection, a phone that was offline — updates it
	// instead of adding a second one.
	ClientID string `json:"client_id" gorm:"size:64;uniqueIndex:idx_annotation_client"`

	CreatedAt time.Time      `json:"created_at"`
	UpdatedAt time.Time      `json:"updated_at"`
	DeletedAt gorm.DeletedAt `json:"-" gorm:"index"`
}

const (
	AnnHighlight = "HIGHLIGHT"
	AnnPen       = "PEN"
	AnnNote      = "NOTE"
	AnnBookmark  = "BOOKMARK"
)

// ReadingPosition is where a reader left a book, so it opens there again.
type ReadingPosition struct {
	UserID           uint      `json:"-" gorm:"primaryKey"`
	DigitalEditionID uint      `json:"digital_edition_id" gorm:"primaryKey"`
	PageSeq          int       `json:"page_seq"`
	UpdatedAt        time.Time `json:"updated_at"`
}

// The audio book.
//
// One sound file per chapter, not per page. A sentence that runs over a page
// break would be cut in two by per-page files, with a gap at every page turn.
// Instead AudioMark says where each page starts in the sound: playing from a
// page is a jump to its start, the reader turns the page when the sound passes
// the next one's start, and turning back while listening jumps the sound back.
// The sound leads and the page follows.

// AudioTrack is one narration of a DigitalEdition.
type AudioTrack struct {
	ID               uint   `json:"id" gorm:"primaryKey"`
	DigitalEditionID uint   `json:"digital_edition_id" gorm:"index"`
	Language         string `json:"language"` // az, tr, en
	Narrator         string `json:"narrator"`
	Kind             string `json:"kind" gorm:"default:HUMAN"` // AudioHuman or AudioTTS
	// DRAFT until every page has a start time; only READY tracks are offered
	// to readers.
	Status     string    `json:"status" gorm:"default:DRAFT"`
	DurationMS int       `json:"duration_ms"`
	CreatedBy  uint      `json:"created_by"`
	CreatedAt  time.Time `json:"created_at"`
	UpdatedAt  time.Time `json:"updated_at"`
}

const (
	AudioHuman = "HUMAN"
	AudioTTS   = "TTS"
	AudioDraft = "DRAFT"
	AudioReady = "READY"
)

// AudioPart is one of a track's sound files, a chapter or so.
type AudioPart struct {
	ID         uint   `json:"id" gorm:"primaryKey"`
	TrackID    uint   `json:"track_id" gorm:"uniqueIndex:idx_audio_part"`
	Seq        int    `json:"seq" gorm:"uniqueIndex:idx_audio_part"` // 1…N, the order they play in
	Title      string `json:"title"`                                 // "Fəsil 3", for the staff list
	FilePath   string `json:"-"`
	Mime       string `json:"mime"`
	DurationMS int    `json:"duration_ms"`
}

// AudioMark is where one page sits in a track's sound.
type AudioMark struct {
	ID      uint `json:"id" gorm:"primaryKey"`
	TrackID uint `json:"track_id" gorm:"uniqueIndex:idx_audio_mark"`
	PageSeq int  `json:"page_seq" gorm:"uniqueIndex:idx_audio_mark"`
	PartSeq int  `json:"part_seq"`
	StartMS int  `json:"start_ms"` // from the start of that part
	EndMS   int  `json:"end_ms"`
	// JSON: [[start_ms, end_ms], …] in the order of DigitalPage.Words, for
	// lighting up the word being read. Empty when the timings were tapped in
	// by hand, which gives pages and not words.
	Words string `json:"-" gorm:"type:text"`
}

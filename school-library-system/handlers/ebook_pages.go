package handlers

import (
	"bytes"
	"encoding/json"
	"fmt"
	"image"
	"image/color"
	"image/jpeg"
	"log"
	"math"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"school-library-system/database"
	"school-library-system/models"

	"github.com/gofiber/fiber/v2"
	xdraw "golang.org/x/image/draw"
	"golang.org/x/image/font"
	"golang.org/x/image/font/gofont/goregular"
	"golang.org/x/image/font/opentype"
	"golang.org/x/image/font/sfnt"
	"golang.org/x/image/math/f64"
	"golang.org/x/image/math/fixed"
	"gorm.io/gorm/clause"
)

// E-books as pages: making them, and handing them out one at a time.
//
// See models/ebook_pages.go for why. The short of it: the reader is sent the
// picture of one page, with their name drawn into it here, and never the book.
//
// **Who turns the PDF into pages.** The librarian's browser, at upload, with
// the same pdf.js the reader used to draw PDFs with. Doing it here would need a
// PDF renderer installed beside the server, and one of the ways this ships is
// a single static binary on cPanel, where nothing can be installed. The
// librarian already holds the PDF, so nothing is given away by rendering it on
// their machine, and this side checks what arrives: a real JPEG of a sensible
// size, and as many word boxes as words.

// pagesRoot is where the page pictures live: inside uploads, so the Docker
// volume keeps them, but not under a static route — main.go serves only
// uploads/covers as files.
const pagesRoot = "uploads/ebooks/pages"

const (
	maxEbookPages = 3000
	maxPageBytes  = 4 << 20
	maxPageWords  = 20000
)

func isStaffRole(role string) bool {
	return role == "librarian" || role == "admin" || role == "manager" || role == "teacher"
}

// readerName is the name drawn on the pages: the pupil's own, or for staff the
// e-mail they signed in with.
func readerName(uid uint) string {
	var stu models.Student
	if database.DB.Where("user_id = ?", uid).Limit(1).Find(&stu).RowsAffected > 0 && strings.TrimSpace(stu.Name) != "" {
		return stu.Name
	}
	var u models.User
	if database.DB.First(&u, uid).Error == nil {
		return u.Email
	}
	return ""
}

/* ----------------------------------------------------- staff: making pages */

// staffBook is the book in the URL, if it is in this librarian's branch.
func staffBook(c *fiber.Ctx) (models.Book, bool, error) {
	var book models.Book
	branchID, err := getUserBranchID(c)
	if err != nil {
		return book, false, c.Status(403).JSON(fiber.Map{"error": "Only a librarian can prepare an e-book"})
	}
	if err := database.DB.Preload("Branch").
		Where("id = ? AND branch_id = ?", c.Params("id"), branchID).First(&book).Error; err != nil {
		return book, false, c.Status(404).JSON(fiber.Map{"error": "Book not found in your branch"})
	}
	return book, true, nil
}

// StartEbookPages opens an upload of a book's pages: a new version, empty,
// PROCESSING until every page has arrived. Readers see "being prepared"
// meanwhile, rather than half a book. Marks readers already made stay: they
// are kept by page number, so a re-upload of the same book lines them up again.
func StartEbookPages(c *fiber.Ctx) error {
	book, ok, err := staffBook(c)
	if !ok {
		return err
	}
	uid, _ := currentUserID(c)
	var req struct {
		PageCount int `json:"page_count"`
	}
	if err := c.BodyParser(&req); err != nil || req.PageCount < 1 || req.PageCount > maxEbookPages {
		return c.Status(400).JSON(fiber.Map{"error": fmt.Sprintf("page_count must be 1–%d", maxEbookPages)})
	}

	var de models.DigitalEdition
	if database.DB.Where("book_id = ?", book.ID).Limit(1).Find(&de).RowsAffected == 0 {
		de = models.DigitalEdition{BookID: book.ID}
	}
	de.SchoolID = book.Branch.SchoolID
	de.EditionID = book.EditionID
	de.Status = models.DigitalProcessing
	de.PageCount = req.PageCount
	de.Version++
	de.CreatedBy = uid
	if err := database.DB.Save(&de).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not start the upload"})
	}
	database.DB.Where("digital_edition_id = ?", de.ID).Delete(&models.DigitalPage{})
	return c.JSON(de)
}

// UploadEbookPage takes one page: the picture, its printed number, its words
// and their boxes.
func UploadEbookPage(c *fiber.Ctx) error {
	book, ok, err := staffBook(c)
	if !ok {
		return err
	}
	var de models.DigitalEdition
	if database.DB.Where("book_id = ?", book.ID).First(&de).Error != nil || de.Status != models.DigitalProcessing {
		return c.Status(409).JSON(fiber.Map{"error": "Start the upload first", "code": "NOT_STARTED"})
	}
	seq, _ := strconv.Atoi(c.Params("seq"))
	if seq < 1 || seq > de.PageCount {
		return c.Status(400).JSON(fiber.Map{"error": "No such page"})
	}

	fh, err := c.FormFile("image")
	if err != nil || fh.Size > maxPageBytes {
		return c.Status(400).JSON(fiber.Map{"error": "A page picture of at most 4 MB is required"})
	}
	f, err := fh.Open()
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Could not read the picture"})
	}
	cfg, format, err := image.DecodeConfig(f)
	f.Close()
	if err != nil || format != "jpeg" {
		return c.Status(400).JSON(fiber.Map{"error": "A page must be a JPEG"})
	}
	if cfg.Width < 200 || cfg.Width > 4000 || cfg.Height < 200 || cfg.Height > 6000 {
		return c.Status(400).JSON(fiber.Map{"error": "The page picture is an odd size"})
	}

	label := strings.TrimSpace(c.FormValue("label"))
	if r := []rune(label); len(r) > 16 {
		label = string(r[:16])
	}
	text := strings.Join(strings.Fields(c.FormValue("text")), " ")
	words, n, err := cleanWordBoxes(c.FormValue("words"))
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": err.Error()})
	}
	if text == "" && n > 0 || n != len(strings.Fields(text)) {
		return c.Status(400).JSON(fiber.Map{"error": "The word boxes and the words do not agree"})
	}

	dir := filepath.Join(pagesRoot, strconv.Itoa(int(de.ID)), "v"+strconv.Itoa(de.Version))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not store the page"})
	}
	path := filepath.Join(dir, fmt.Sprintf("%04d.jpg", seq))
	if err := c.SaveFile(fh, path); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not store the page"})
	}

	page := models.DigitalPage{
		DigitalEditionID: de.ID, Seq: seq, Label: label,
		ImagePath: filepath.ToSlash(path), Width: cfg.Width, Height: cfg.Height,
		Text: text, Words: words,
	}
	if err := database.DB.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "digital_edition_id"}, {Name: "seq"}},
		DoUpdates: clause.AssignmentColumns([]string{"label", "image_path", "width", "height", "text", "words"}),
	}).Create(&page).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not store the page"})
	}
	return c.JSON(fiber.Map{"seq": seq})
}

// cleanWordBoxes checks the boxes are fractions of the page and writes them
// back compactly: four decimals is a tenth of a millimetre on A4.
func cleanWordBoxes(raw string) (string, int, error) {
	if strings.TrimSpace(raw) == "" {
		return "[]", 0, nil
	}
	var boxes [][4]float64
	if err := json.Unmarshal([]byte(raw), &boxes); err != nil {
		return "", 0, fmt.Errorf("the word boxes are not [[x,y,w,h],…]")
	}
	if len(boxes) > maxPageWords {
		return "", 0, fmt.Errorf("too many words on one page")
	}
	var b strings.Builder
	b.WriteByte('[')
	for i, bx := range boxes {
		for _, v := range bx {
			if math.IsNaN(v) || v < -0.01 || v > 1.01 {
				return "", 0, fmt.Errorf("a word box is outside its page")
			}
		}
		if i > 0 {
			b.WriteByte(',')
		}
		b.WriteByte('[')
		for j, v := range bx {
			if j > 0 {
				b.WriteByte(',')
			}
			b.WriteString(strconv.FormatFloat(math.Round(math.Max(0, math.Min(1, v))*10000)/10000, 'f', -1, 64))
		}
		b.WriteByte(']')
	}
	b.WriteByte(']')
	return b.String(), len(boxes), nil
}

// FinishEbookPages makes the new pages the book, once every one is there.
func FinishEbookPages(c *fiber.Ctx) error {
	book, ok, err := staffBook(c)
	if !ok {
		return err
	}
	var de models.DigitalEdition
	if database.DB.Where("book_id = ?", book.ID).First(&de).Error != nil || de.Status != models.DigitalProcessing {
		return c.Status(409).JSON(fiber.Map{"error": "Start the upload first", "code": "NOT_STARTED"})
	}
	var have []int
	database.DB.Model(&models.DigitalPage{}).Where("digital_edition_id = ?", de.ID).Order("seq").Pluck("seq", &have)
	if len(have) != de.PageCount {
		got := map[int]bool{}
		for _, s := range have {
			got[s] = true
		}
		missing := []int{}
		for s := 1; s <= de.PageCount && len(missing) < 20; s++ {
			if !got[s] {
				missing = append(missing, s)
			}
		}
		return c.Status(400).JSON(fiber.Map{"error": "Some pages have not arrived", "code": "MISSING_PAGES", "missing": missing})
	}
	de.Status = models.DigitalReady
	if err := database.DB.Save(&de).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not finish the upload"})
	}

	// Earlier versions' pictures are nobody's now.
	root := filepath.Join(pagesRoot, strconv.Itoa(int(de.ID)))
	if entries, err := os.ReadDir(root); err == nil {
		for _, e := range entries {
			if e.IsDir() && e.Name() != "v"+strconv.Itoa(de.Version) {
				os.RemoveAll(filepath.Join(root, e.Name()))
			}
		}
	}
	return c.JSON(de)
}

/* --------------------------------------------------- readers: one at a time */

type ebookAccess struct {
	uid  uint
	role string
	book models.Book
	de   models.DigitalEdition
}

// openDigital is the book in the URL as pages, if this reader may open it.
// On a nil result the refusal has been written and err is what to return.
func openDigital(c *fiber.Ctx) (*ebookAccess, error) {
	uid, err := currentUserID(c)
	if err != nil {
		return nil, err
	}
	a := &ebookAccess{uid: uid}
	a.role, _ = c.Locals("role").(string)
	if err := database.DB.First(&a.book, c.Params("id")).Error; err != nil {
		return nil, c.Status(404).JSON(fiber.Map{"error": "Book not found"})
	}
	if database.DB.Where("book_id = ? AND status = ?", a.book.ID, models.DigitalReady).Limit(1).Find(&a.de).RowsAffected == 0 {
		return nil, c.Status(404).JSON(fiber.Map{"error": "This e-book is still being prepared", "code": "NOT_READY"})
	}
	if !canReadEbook(uid, a.book, a.role) {
		return nil, c.Status(403).JSON(fiber.Map{"error": "Add this book to your shelf to read it", "code": "NOT_YOURS"})
	}
	return a, nil
}

func (a *ebookAccess) page(c *fiber.Ctx) (models.DigitalPage, bool, error) {
	var p models.DigitalPage
	seq, _ := strconv.Atoi(c.Params("seq"))
	if database.DB.Where("digital_edition_id = ? AND seq = ?", a.de.ID, seq).First(&p).Error != nil {
		return p, false, c.Status(404).JSON(fiber.Map{"error": "No such page"})
	}
	return p, true, nil
}

// GetEbookPage is one page's picture, with the reader's name drawn into it.
//
// Drawn here, into the pixels, not laid over it in the browser: an overlay
// is one deleted element away from gone, and a picture saved from the network
// tab would be clean. This way a screenshot, a saved file and a photograph of
// the screen all say whose account the page came out of.
func GetEbookPage(c *fiber.Ctx) error {
	a, err := openDigital(c)
	if a == nil {
		return err
	}
	p, ok, err := a.page(c)
	if !ok {
		return err
	}
	if !pacePage(a.uid, a.de.ID, p.Seq, isStaffRole(a.role)) {
		return c.Status(429).JSON(fiber.Map{
			"error": "Pages are being turned faster than anyone reads. Wait a moment.",
			"code":  "SLOW_DOWN"})
	}

	f, err := os.Open(filepath.FromSlash(p.ImagePath))
	if err != nil {
		log.Printf("[ebook] page %d of book %d is missing on disk: %v", p.Seq, a.book.ID, err)
		return c.Status(404).JSON(fiber.Map{"error": "No such page"})
	}
	img, err := jpeg.Decode(f)
	f.Close()
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not read the page"})
	}

	line := readerName(a.uid) + "  ·  #" + strconv.Itoa(int(a.uid)) + "  ·  " + time.Now().Format("02.01.2006")
	var buf bytes.Buffer
	if err := jpeg.Encode(&buf, watermark(img, line), &jpeg.Options{Quality: 82}); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not read the page"})
	}
	c.Set("Content-Type", "image/jpeg")
	c.Set("Cache-Control", "private, no-store")
	c.Set("X-Content-Type-Options", "nosniff")
	return c.Send(buf.Bytes())
}

// GetEbookPageWords is where the words are on a page, without the words: what
// the highlighter snaps to and the audio lights up.
func GetEbookPageWords(c *fiber.Ctx) error {
	a, err := openDigital(c)
	if a == nil {
		return err
	}
	p, ok, err := a.page(c)
	if !ok {
		return err
	}
	words := p.Words
	if words == "" {
		words = "[]"
	}
	return c.JSON(fiber.Map{"seq": p.Seq, "label": p.Label, "words": json.RawMessage(words)})
}

// SaveReadingPosition remembers the page a reader is on, so the book opens
// there next time, on whichever device.
func SaveReadingPosition(c *fiber.Ctx) error {
	a, err := openDigital(c)
	if a == nil {
		return err
	}
	var req struct {
		PageSeq int `json:"page_seq"`
	}
	if err := c.BodyParser(&req); err != nil || req.PageSeq < 1 || req.PageSeq > a.de.PageCount {
		return c.Status(400).JSON(fiber.Map{"error": "No such page"})
	}
	pos := models.ReadingPosition{UserID: a.uid, DigitalEditionID: a.de.ID, PageSeq: req.PageSeq}
	database.DB.Clauses(clause.OnConflict{
		Columns:   []clause.Column{{Name: "user_id"}, {Name: "digital_edition_id"}},
		DoUpdates: clause.AssignmentColumns([]string{"page_seq", "updated_at"}),
	}).Create(&pos)
	return c.JSON(pos)
}

/* ------------------------------------------------------- the pace of pages */

// pacePage is the brake on pulling a book out page by page.
//
// Each reader has a bucket of page turns that refills at a reading pace. A
// page seen in the last half hour is free, so going back and forth costs
// nothing; a new page costs one. Somebody reading never empties it. A script
// does, at the page it stops being reading — and gets told to wait, which
// turns "save the book" from a minute's work into an afternoon with their
// name on every page. Staff, who flick through to check an upload, get a
// bigger bucket.
//
// In memory, per process: a restart forgets it, which costs nothing worth
// keeping.
type pageBucket struct {
	tokens float64
	at     time.Time
	seen   map[string]time.Time
	warned time.Time
}

var pacing = struct {
	sync.Mutex
	m map[uint]*pageBucket
}{m: map[uint]*pageBucket{}}

func pacePage(uid, deID uint, seq int, staff bool) bool {
	capacity, perSecond := 30.0, 0.25 // 15 new pages a minute, 30 at a burst
	if staff {
		capacity, perSecond = 200, 2
	}
	key := strconv.Itoa(int(deID)) + "/" + strconv.Itoa(seq)
	now := time.Now()

	pacing.Lock()
	defer pacing.Unlock()
	b := pacing.m[uid]
	if b == nil {
		b = &pageBucket{tokens: capacity, at: now, seen: map[string]time.Time{}}
		pacing.m[uid] = b
	}
	b.tokens = math.Min(capacity, b.tokens+now.Sub(b.at).Seconds()*perSecond)
	b.at = now
	if t, ok := b.seen[key]; ok && now.Sub(t) < 30*time.Minute {
		b.seen[key] = now
		return true
	}
	if b.tokens < 1 {
		if now.Sub(b.warned) > 10*time.Minute {
			b.warned = now
			log.Printf("[ebook] user %d is pulling pages of digital edition %d faster than reading", uid, deID)
		}
		return false
	}
	b.tokens--
	b.seen[key] = now
	if len(b.seen) > 4000 {
		for k, t := range b.seen {
			if now.Sub(t) > 30*time.Minute {
				delete(b.seen, k)
			}
		}
	}
	return true
}

/* ------------------------------------------------------------ the watermark */

var (
	markFontOnce sync.Once
	markFont     *opentype.Font
)

// watermark draws line three times across the page, faint and on a slant:
// top, middle and bottom, so cropping a part of the page does not lose it.
func watermark(src image.Image, line string) image.Image {
	markFontOnce.Do(func() {
		markFont, _ = opentype.Parse(goregular.TTF)
	})
	b := src.Bounds()
	dst := image.NewRGBA(b)
	xdraw.Draw(dst, b, src, b.Min, xdraw.Src)
	if markFont == nil || line == "" {
		return dst
	}
	line = drawable(markFont, line)

	size := math.Max(14, float64(b.Dx())/34)
	face, err := opentype.NewFace(markFont, &opentype.FaceOptions{Size: size, DPI: 72, Hinting: font.HintingNone})
	if err != nil {
		return dst
	}
	defer face.Close()

	pad := int(size)
	w := font.MeasureString(face, line).Ceil() + 2*pad
	h := int(size * 1.6)
	strip := image.NewNRGBA(image.Rect(0, 0, w, h))
	d := font.Drawer{
		Dst:  strip,
		Src:  image.NewUniform(color.NRGBA{R: 15, G: 23, B: 42, A: 46}),
		Face: face,
		Dot:  fixed.P(pad, int(size*1.15)),
	}
	d.DrawString(line)

	angle := -math.Pi / 7
	cos, sin := math.Cos(angle), math.Sin(angle)
	csx, csy := float64(w)/2, float64(h)/2
	for _, at := range []float64{0.22, 0.5, 0.78} {
		cdx := float64(b.Min.X) + float64(b.Dx())/2
		cdy := float64(b.Min.Y) + float64(b.Dy())*at
		m := f64.Aff3{
			cos, -sin, cdx - (cos*csx - sin*csy),
			sin, cos, cdy - (sin*csx + cos*csy),
		}
		xdraw.BiLinear.Transform(dst, m, strip, strip.Bounds(), xdraw.Over, nil)
	}
	return dst
}

// drawable swaps letters the font has no shape for — the Go font has no ə —
// for the nearest it has, rather than drawing a box in the middle of a name.
func drawable(f *opentype.Font, s string) string {
	var buf sfnt.Buffer
	near := map[rune]rune{'ə': 'e', 'Ə': 'E'}
	out := []rune{}
	for _, r := range s {
		if i, err := f.GlyphIndex(&buf, r); err == nil && i != 0 {
			out = append(out, r)
		} else if n, ok := near[r]; ok {
			out = append(out, n)
		} else {
			out = append(out, '?')
		}
	}
	return string(out)
}

/* ------------------------------------------------------------ a reader's marks */

var (
	clientIDRe = regexp.MustCompile(`^[A-Za-z0-9_-]{8,64}$`)
	colourRe   = regexp.MustCompile(`^#[0-9a-fA-F]{6}$`)
)

const maxAnnotationsPerBook = 5000

// ListAnnotations is everything this reader has marked in this book.
func ListAnnotations(c *fiber.Ctx) error {
	a, err := openDigital(c)
	if a == nil {
		return err
	}
	list := []models.Annotation{}
	database.DB.Where("user_id = ? AND digital_edition_id = ?", a.uid, a.de.ID).
		Order("page_seq, created_at").Find(&list)
	return c.JSON(list)
}

// SaveAnnotation creates or updates one mark, by the id the device gave it.
func SaveAnnotation(c *fiber.Ctx) error {
	a, err := openDigital(c)
	if a == nil {
		return err
	}
	cid := c.Params("client")
	if !clientIDRe.MatchString(cid) {
		return c.Status(400).JSON(fiber.Map{"error": "A mark needs an id of 8–64 letters, digits, - or _"})
	}
	var req struct {
		PageSeq int             `json:"page_seq"`
		Kind    string          `json:"kind"`
		Color   string          `json:"color"`
		Data    json.RawMessage `json:"data"`
		Text    string          `json:"text"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Could not read the mark"})
	}
	limit := 8 << 10
	switch req.Kind {
	case models.AnnPen:
		limit = 96 << 10 // strokes are long lists of points
	case models.AnnHighlight, models.AnnBookmark:
	case models.AnnNote:
		if strings.TrimSpace(req.Text) == "" {
			return c.Status(400).JSON(fiber.Map{"error": "A note needs words"})
		}
	default:
		return c.Status(400).JSON(fiber.Map{"error": "Unknown kind of mark"})
	}
	if req.PageSeq < 1 || req.PageSeq > a.de.PageCount {
		return c.Status(400).JSON(fiber.Map{"error": "No such page"})
	}
	if req.Color != "" && !colourRe.MatchString(req.Color) {
		return c.Status(400).JSON(fiber.Map{"error": "A colour is #rrggbb"})
	}
	data := strings.TrimSpace(string(req.Data))
	if data == "" || data == "null" {
		data = "{}"
	}
	if !json.Valid([]byte(data)) || data[0] != '{' || len(data) > limit {
		return c.Status(400).JSON(fiber.Map{"error": "The mark's shape is not valid"})
	}
	if r := []rune(req.Text); len(r) > 2000 {
		req.Text = string(r[:2000])
	}

	var mark models.Annotation
	found := database.DB.Unscoped().Where("user_id = ? AND client_id = ?", a.uid, cid).Limit(1).Find(&mark).RowsAffected > 0
	if found && mark.DigitalEditionID != a.de.ID {
		return c.Status(409).JSON(fiber.Map{"error": "That id belongs to a mark in another book"})
	}
	if !found {
		var n int64
		database.DB.Model(&models.Annotation{}).
			Where("user_id = ? AND digital_edition_id = ?", a.uid, a.de.ID).Count(&n)
		if n >= maxAnnotationsPerBook {
			return c.Status(400).JSON(fiber.Map{"error": "That is as many marks as one book can hold"})
		}
		mark = models.Annotation{UserID: a.uid, DigitalEditionID: a.de.ID, ClientID: cid}
	}
	mark.PageSeq, mark.Kind, mark.Color, mark.Data, mark.Text = req.PageSeq, req.Kind, req.Color, data, req.Text
	mark.DeletedAt.Valid = false
	if err := database.DB.Unscoped().Save(&mark).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not save the mark"})
	}
	return c.JSON(mark)
}

// DeleteAnnotation rubs a mark out.
func DeleteAnnotation(c *fiber.Ctx) error {
	a, err := openDigital(c)
	if a == nil {
		return err
	}
	res := database.DB.Where("user_id = ? AND digital_edition_id = ? AND client_id = ?",
		a.uid, a.de.ID, c.Params("client")).Delete(&models.Annotation{})
	return c.JSON(fiber.Map{"deleted": res.RowsAffected})
}

// ListMyAnnotations is every note, highlight and bookmark this reader has made,
// newest first, for the notes list on their shelf. Which page and which
// colour — not the words under a highlight: an endpoint that read highlighted
// passages back would be a way to copy the book out a passage at a time.
func ListMyAnnotations(c *fiber.Ctx) error {
	uid, err := currentUserID(c)
	if err != nil {
		return err
	}
	type row struct {
		ID        uint      `json:"id"`
		ClientID  string    `json:"client_id"`
		BookID    uint      `json:"book_id"`
		Title     string    `json:"title"`
		PageSeq   int       `json:"page_seq"`
		PageLabel string    `json:"page_label"`
		Kind      string    `json:"kind"`
		Color     string    `json:"color"`
		Text      string    `json:"text"`
		UpdatedAt time.Time `json:"updated_at"`
	}
	rows := []row{}
	database.DB.Raw(`
		SELECT a.id, a.client_id, de.book_id, b.title, a.page_seq, COALESCE(p.label, '') AS page_label,
		       a.kind, a.color, a.text, a.updated_at
		  FROM annotations a
		  JOIN digital_editions de ON de.id = a.digital_edition_id
		  JOIN books b ON b.id = de.book_id
		  LEFT JOIN digital_pages p ON p.digital_edition_id = a.digital_edition_id AND p.seq = a.page_seq
		 WHERE a.user_id = ? AND a.deleted_at IS NULL AND a.kind <> ?
		 ORDER BY a.updated_at DESC
		 LIMIT 500`, uid, models.AnnPen).Scan(&rows)
	return c.JSON(rows)
}

package handlers

import (
	"crypto/hmac"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"io"
	"mime/multipart"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
	"time"

	"school-library-system/config"
	"school-library-system/database"
	"school-library-system/models"

	"github.com/gofiber/fiber/v2"
	"gorm.io/gorm"
)

// The audio book: a narration of a DigitalEdition, in chapter-sized files, with
// the start of every page in it. See models/ebook_pages.go for why chapters
// and not pages.
//
// Where the page timings come from, today: a librarian listens once and taps
// "next page" as the narrator reaches each one, in the staff screen. That gives
// pages, not words — the words of AudioMark stay empty until a computer voice
// (which reports the time of every word it speaks) or an alignment tool fills
// them.
//
// **How the sound reaches the reader.** An <audio> element cannot send the
// login header, so each file is reached by a link signed for one reader and
// one track, good for a few hours, on a route outside the login check. The
// link is the permission: it names who it was made for, and it stops working.
// It is not a wall — the sound that comes out of the speakers can be recorded
// — but there is no file sitting at a URL for anyone to pass around.

const audioRoot = "uploads/ebooks/audio"

const audioLinkLife = 8 * time.Hour

var audioTypes = map[string]string{
	".mp3": "audio/mpeg", ".m4a": "audio/mp4", ".aac": "audio/aac",
	".ogg": "audio/ogg", ".opus": "audio/ogg", ".webm": "audio/webm", ".wav": "audio/wav",
}

/* ------------------------------------------------------------- signed links */

func audioSig(uid, trackID uint, exp int64) string {
	m := hmac.New(sha256.New, []byte(config.JWTSecret))
	fmt.Fprintf(m, "audio|%d|%d|%d", uid, trackID, exp)
	return hex.EncodeToString(m.Sum(nil))[:32]
}

func audioLink(uid, trackID uint, seq int) string {
	exp := time.Now().Add(audioLinkLife).Unix()
	return fmt.Sprintf("/api/audio-stream/%d/%d?u=%d&e=%d&s=%s", trackID, seq, uid, exp, audioSig(uid, trackID, exp))
}

// readerAudio is the narrations a reader may play, with a link to every part
// and the page timings. Only READY tracks: a draft has pages without times.
func readerAudio(uid, deID uint) []fiber.Map {
	var tracks []models.AudioTrack
	database.DB.Where("digital_edition_id = ? AND status = ?", deID, models.AudioReady).Order("id").Find(&tracks)
	out := []fiber.Map{}
	for _, t := range tracks {
		var parts []models.AudioPart
		database.DB.Where("track_id = ?", t.ID).Order("seq").Find(&parts)
		var marks []models.AudioMark
		database.DB.Where("track_id = ?", t.ID).Order("page_seq").Find(&marks)
		ps := []fiber.Map{}
		for _, p := range parts {
			ps = append(ps, fiber.Map{"seq": p.Seq, "title": p.Title, "duration_ms": p.DurationMS, "url": audioLink(uid, t.ID, p.Seq)})
		}
		out = append(out, fiber.Map{
			"id": t.ID, "language": t.Language, "narrator": t.Narrator, "kind": t.Kind,
			"duration_ms": t.DurationMS, "parts": ps, "marks": marks,
		})
	}
	return out
}

// StreamAudioPart sends one part of a narration to the holder of a signed link,
// in ranges, so the player can start before the end has arrived and jump to a
// page without downloading what comes before it.
func StreamAudioPart(c *fiber.Ctx) error {
	trackID, _ := strconv.Atoi(c.Params("track"))
	seq, _ := strconv.Atoi(c.Params("seq"))
	uid, _ := strconv.Atoi(c.Query("u"))
	exp, _ := strconv.ParseInt(c.Query("e"), 10, 64)
	sig := c.Query("s")
	if trackID <= 0 || uid <= 0 || time.Now().Unix() > exp ||
		!hmac.Equal([]byte(sig), []byte(audioSig(uint(uid), uint(trackID), exp))) {
		return c.Status(403).JSON(fiber.Map{"error": "This link has expired. Open the book again.", "code": "LINK_EXPIRED"})
	}
	var part models.AudioPart
	if database.DB.Where("track_id = ? AND seq = ?", trackID, seq).First(&part).Error != nil {
		return c.Status(404).JSON(fiber.Map{"error": "No such part"})
	}
	c.Set("Content-Type", part.Mime)
	c.Set("Cache-Control", "private, no-store")
	c.Set("Content-Disposition", "inline")
	c.Set("X-Content-Type-Options", "nosniff")
	return c.SendFile(filepath.FromSlash(part.FilePath))
}

/* ---------------------------------------------------- staff: making a track */

// staffTrack is the track in the URL, if its book is in this librarian's branch.
func staffTrack(c *fiber.Ctx) (models.AudioTrack, bool, error) {
	var t models.AudioTrack
	branchID, err := getUserBranchID(c)
	if err != nil {
		return t, false, c.Status(403).JSON(fiber.Map{"error": "Only a librarian can prepare audio"})
	}
	err = database.DB.Joins("JOIN digital_editions de ON de.id = audio_tracks.digital_edition_id").
		Joins("JOIN books b ON b.id = de.book_id").
		Where("audio_tracks.id = ? AND b.branch_id = ?", c.Params("track"), branchID).
		First(&t).Error
	if err != nil {
		return t, false, c.Status(404).JSON(fiber.Map{"error": "Track not found in your branch"})
	}
	return t, true, nil
}

func staffDigital(c *fiber.Ctx) (models.DigitalEdition, bool, error) {
	var de models.DigitalEdition
	book, ok, err := staffBook(c)
	if !ok {
		return de, false, err
	}
	if database.DB.Where("book_id = ?", book.ID).Limit(1).Find(&de).RowsAffected == 0 {
		return de, false, c.Status(409).JSON(fiber.Map{"error": "Prepare the pages first", "code": "NO_PAGES"})
	}
	return de, true, nil
}

// ListAudioTracks is every narration of the book, drafts too, for the staff
// screen.
func ListAudioTracks(c *fiber.Ctx) error {
	de, ok, err := staffDigital(c)
	if !ok {
		return err
	}
	var tracks []models.AudioTrack
	database.DB.Where("digital_edition_id = ?", de.ID).Order("id").Find(&tracks)
	out := []fiber.Map{}
	for _, t := range tracks {
		var parts []models.AudioPart
		database.DB.Where("track_id = ?", t.ID).Order("seq").Find(&parts)
		var marks []models.AudioMark
		database.DB.Where("track_id = ?", t.ID).Order("page_seq").Find(&marks)
		uid, _ := currentUserID(c)
		ps := []fiber.Map{}
		for _, p := range parts {
			ps = append(ps, fiber.Map{"seq": p.Seq, "title": p.Title, "duration_ms": p.DurationMS, "url": audioLink(uid, t.ID, p.Seq)})
		}
		out = append(out, fiber.Map{"track": t, "parts": ps, "marks": marks})
	}
	return c.JSON(fiber.Map{"digital_edition": de, "tracks": out})
}

// CreateAudioTrack starts a narration, as a draft.
func CreateAudioTrack(c *fiber.Ctx) error {
	de, ok, err := staffDigital(c)
	if !ok {
		return err
	}
	uid, _ := currentUserID(c)
	var req struct {
		Language string `json:"language"`
		Narrator string `json:"narrator"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Could not read the track"})
	}
	t := models.AudioTrack{
		DigitalEditionID: de.ID, Language: trimTo(req.Language, 8), Narrator: trimTo(req.Narrator, 120),
		Kind: models.AudioHuman, Status: models.AudioDraft, CreatedBy: uid,
	}
	if err := database.DB.Create(&t).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not create the track"})
	}
	return c.JSON(t)
}

func trimTo(s string, n int) string {
	s = strings.TrimSpace(s)
	if r := []rune(s); len(r) > n {
		return string(r[:n])
	}
	return s
}

// UpdateAudioTrack renames a track, or offers it to readers (READY) or takes it
// back (DRAFT). READY needs sound and at least one page timed.
func UpdateAudioTrack(c *fiber.Ctx) error {
	t, ok, err := staffTrack(c)
	if !ok {
		return err
	}
	var req struct {
		Language *string `json:"language"`
		Narrator *string `json:"narrator"`
		Status   *string `json:"status"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Could not read the track"})
	}
	if req.Language != nil {
		t.Language = trimTo(*req.Language, 8)
	}
	if req.Narrator != nil {
		t.Narrator = trimTo(*req.Narrator, 120)
	}
	if req.Status != nil {
		switch *req.Status {
		case models.AudioDraft:
		case models.AudioReady:
			var parts, marks int64
			database.DB.Model(&models.AudioPart{}).Where("track_id = ?", t.ID).Count(&parts)
			database.DB.Model(&models.AudioMark{}).Where("track_id = ?", t.ID).Count(&marks)
			if parts == 0 || marks == 0 {
				return c.Status(400).JSON(fiber.Map{"error": "Add the sound and time the pages first", "code": "NOT_TIMED"})
			}
		default:
			return c.Status(400).JSON(fiber.Map{"error": "Status is DRAFT or READY"})
		}
		t.Status = *req.Status
	}
	database.DB.Save(&t)
	return c.JSON(t)
}

// DeleteAudioTrack removes a narration and its files.
func DeleteAudioTrack(c *fiber.Ctx) error {
	t, ok, err := staffTrack(c)
	if !ok {
		return err
	}
	database.DB.Transaction(func(tx *gorm.DB) error {
		tx.Where("track_id = ?", t.ID).Delete(&models.AudioMark{})
		tx.Where("track_id = ?", t.ID).Delete(&models.AudioPart{})
		return tx.Delete(&t).Error
	})
	os.RemoveAll(filepath.Join(audioRoot, strconv.Itoa(int(t.ID))))
	return c.JSON(fiber.Map{"deleted": true})
}

// UploadAudioPart adds the next part of a narration. The browser measures its
// length before sending it, so nothing here has to decode audio.
func UploadAudioPart(c *fiber.Ctx) error {
	t, ok, err := staffTrack(c)
	if !ok {
		return err
	}
	fh, err := c.FormFile("file")
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Choose a sound file"})
	}
	ext := strings.ToLower(filepath.Ext(fh.Filename))
	mime, known := audioTypes[ext]
	if !known {
		return c.Status(400).JSON(fiber.Map{"error": "A part must be mp3, m4a, aac, ogg, opus, webm or wav"})
	}
	if !looksLikeAudio(fh.Open) {
		return c.Status(400).JSON(fiber.Map{"error": "That file is not sound"})
	}
	dur, _ := strconv.Atoi(c.FormValue("duration_ms"))
	if dur < 1000 || dur > 6*3600*1000 {
		return c.Status(400).JSON(fiber.Map{"error": "Could not tell how long the part is"})
	}

	var last int
	database.DB.Model(&models.AudioPart{}).Where("track_id = ?", t.ID).Select("COALESCE(MAX(seq), 0)").Row().Scan(&last)
	seq := last + 1
	dir := filepath.Join(audioRoot, strconv.Itoa(int(t.ID)))
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not store the part"})
	}
	path := filepath.Join(dir, fmt.Sprintf("%03d_%d%s", seq, time.Now().UnixNano(), ext))
	if err := c.SaveFile(fh, path); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not store the part"})
	}
	title := trimTo(c.FormValue("title"), 120)
	if title == "" {
		title = trimTo(strings.TrimSuffix(fh.Filename, ext), 120)
	}
	part := models.AudioPart{TrackID: t.ID, Seq: seq, Title: title, FilePath: filepath.ToSlash(path), Mime: mime, DurationMS: dur}
	if err := database.DB.Create(&part).Error; err != nil {
		os.Remove(path)
		return c.Status(500).JSON(fiber.Map{"error": "Could not store the part"})
	}
	recountTrack(t.ID)
	return c.JSON(part)
}

// looksLikeAudio checks the first bytes: the extension is the uploader's word,
// the bytes are the file's.
func looksLikeAudio(open func() (multipart.File, error)) bool {
	f, err := open()
	if err != nil {
		return false
	}
	defer f.Close()
	h := make([]byte, 12)
	n, _ := io.ReadFull(f, h)
	h = h[:n]
	switch {
	case len(h) >= 3 && string(h[:3]) == "ID3": // mp3 with tags
	case len(h) >= 2 && h[0] == 0xFF && h[1]&0xE0 == 0xE0: // mp3/aac frame
	case len(h) >= 8 && string(h[4:8]) == "ftyp": // m4a
	case len(h) >= 4 && string(h[:4]) == "OggS": // ogg, opus
	case len(h) >= 4 && h[0] == 0x1A && h[1] == 0x45 && h[2] == 0xDF && h[3] == 0xA3: // webm
	case len(h) >= 12 && string(h[:4]) == "RIFF" && string(h[8:12]) == "WAVE":
	default:
		return false
	}
	return true
}

// DeleteAudioPart removes a part, with the page timings that pointed into it,
// and closes the gap so the parts still run 1…N.
func DeleteAudioPart(c *fiber.Ctx) error {
	t, ok, err := staffTrack(c)
	if !ok {
		return err
	}
	seq, _ := strconv.Atoi(c.Params("seq"))
	var part models.AudioPart
	if database.DB.Where("track_id = ? AND seq = ?", t.ID, seq).First(&part).Error != nil {
		return c.Status(404).JSON(fiber.Map{"error": "No such part"})
	}
	database.DB.Transaction(func(tx *gorm.DB) error {
		tx.Delete(&part)
		tx.Where("track_id = ? AND part_seq = ?", t.ID, seq).Delete(&models.AudioMark{})
		// Two steps, so the unique (track, seq) index never sees a clash.
		tx.Model(&models.AudioPart{}).Where("track_id = ? AND seq > ?", t.ID, seq).Update("seq", gorm.Expr("-(seq - 1)"))
		tx.Model(&models.AudioPart{}).Where("track_id = ? AND seq < 0", t.ID).Update("seq", gorm.Expr("-seq"))
		return tx.Model(&models.AudioMark{}).Where("track_id = ? AND part_seq > ?", t.ID, seq).
			Update("part_seq", gorm.Expr("part_seq - 1")).Error
	})
	os.Remove(filepath.FromSlash(part.FilePath))
	recountTrack(t.ID)
	return c.JSON(fiber.Map{"deleted": true})
}

func recountTrack(trackID uint) {
	var total int
	database.DB.Model(&models.AudioPart{}).Where("track_id = ?", trackID).
		Select("COALESCE(SUM(duration_ms), 0)").Row().Scan(&total)
	database.DB.Model(&models.AudioTrack{}).Where("id = ?", trackID).Update("duration_ms", total)
	var parts int64
	database.DB.Model(&models.AudioPart{}).Where("track_id = ?", trackID).Count(&parts)
	if parts == 0 {
		database.DB.Model(&models.AudioTrack{}).Where("id = ?", trackID).Update("status", models.AudioDraft)
	}
}

// SaveAudioMarks replaces the page timings of a track: where each page starts,
// in which part. Each page ends where the next timed page in the same part
// starts, or at the end of the part.
func SaveAudioMarks(c *fiber.Ctx) error {
	t, ok, err := staffTrack(c)
	if !ok {
		return err
	}
	var de models.DigitalEdition
	database.DB.First(&de, t.DigitalEditionID)
	var req []struct {
		PageSeq int `json:"page_seq"`
		PartSeq int `json:"part_seq"`
		StartMS int `json:"start_ms"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Could not read the timings"})
	}
	var parts []models.AudioPart
	database.DB.Where("track_id = ?", t.ID).Order("seq").Find(&parts)
	length := map[int]int{}
	for _, p := range parts {
		length[p.Seq] = p.DurationMS
	}

	marks := []models.AudioMark{}
	seen := map[int]bool{}
	for _, m := range req {
		if m.PageSeq < 1 || m.PageSeq > de.PageCount || seen[m.PageSeq] {
			return c.Status(400).JSON(fiber.Map{"error": fmt.Sprintf("Page %d is out of the book or timed twice", m.PageSeq)})
		}
		l, ok := length[m.PartSeq]
		if !ok || m.StartMS < 0 || m.StartMS >= l {
			return c.Status(400).JSON(fiber.Map{"error": fmt.Sprintf("Page %d starts outside its part", m.PageSeq)})
		}
		seen[m.PageSeq] = true
		marks = append(marks, models.AudioMark{TrackID: t.ID, PageSeq: m.PageSeq, PartSeq: m.PartSeq, StartMS: m.StartMS})
	}
	// Pages are read in order, so the sound has to run in order too: a later
	// page never starts before an earlier one.
	sortMarks(marks)
	for i := range marks {
		if i > 0 {
			p := marks[i-1]
			if marks[i].PartSeq < p.PartSeq || (marks[i].PartSeq == p.PartSeq && marks[i].StartMS <= p.StartMS) {
				return c.Status(400).JSON(fiber.Map{"error": fmt.Sprintf("Page %d starts before page %d", marks[i].PageSeq, p.PageSeq)})
			}
		}
		marks[i].EndMS = length[marks[i].PartSeq]
		if i+1 < len(marks) && marks[i+1].PartSeq == marks[i].PartSeq {
			marks[i].EndMS = marks[i+1].StartMS
		}
	}
	err = database.DB.Transaction(func(tx *gorm.DB) error {
		if err := tx.Where("track_id = ?", t.ID).Delete(&models.AudioMark{}).Error; err != nil {
			return err
		}
		if len(marks) == 0 {
			return nil
		}
		return tx.Create(&marks).Error
	})
	if err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not save the timings"})
	}
	if len(marks) == 0 {
		database.DB.Model(&t).Update("status", models.AudioDraft)
	}
	return c.JSON(marks)
}

func sortMarks(m []models.AudioMark) {
	sort.Slice(m, func(i, j int) bool { return m[i].PageSeq < m[j].PageSeq })
}

package handlers

import (
	"crypto/rand"
	"encoding/hex"
	"os"
	"path/filepath"
	"strings"
	"time"

	"github.com/gofiber/fiber/v2"

	"school-library-system/database"
	"school-library-system/models"
)

// How a reader presents themselves, and who they have agreed may look.
//
// The rule that runs through this file: the client never names a colour, a
// banner or a file path. It names a key, and the server decides what that
// key means — or falls back to the default. The photo is the one piece of
// reader-supplied content here, and it does not reach another pupil's screen
// until a librarian has looked at it.

const photoDir = "uploads/avatars"

// 5 MB, as the customise screen promises. The app's own body limit is 30 MB,
// so without this a reader could put a 30 MB photo in the moderation queue.
const maxPhotoBytes = 5 << 20

var photoExts = map[string]bool{".jpg": true, ".jpeg": true, ".png": true}

// settingsFor loads a reader's settings, creating the row with its defaults
// the first time. Every caller gets a usable record, never a zero struct.
func settingsFor(uid uint) models.ProfileSettings {
	var s models.ProfileSettings
	if err := database.DB.First(&s, "user_id = ?", uid).Error; err == nil {
		return s
	}
	s = models.ProfileSettings{
		UserID: uid, AvatarColor: "navy", BannerKey: "shelf",
		PhotoStatus: models.PhotoNone, Visibility: models.VisibilityClass,
		ShowReading: true, ShowFavorites: true, ShowReviews: true,
		ShowWant: true, ShowFinished: false,
	}
	// A race here is harmless: both callers want the same defaults, and the
	// primary key makes the second insert fail rather than duplicate.
	database.DB.Create(&s)
	return s
}

// earnedBadges is the set of badge codes this reader has actually earned,
// which is what decides whether a locked banner is theirs to pick.
func earnedBadges(uid uint) map[string]bool {
	var rows []struct {
		Code string
	}
	database.DB.Table("user_badges").
		Select("badges.code AS code").
		Joins("JOIN badges ON badges.id = user_badges.badge_id").
		Where("user_badges.user_id = ?", uid).Scan(&rows)
	out := map[string]bool{}
	for _, r := range rows {
		out[r.Code] = true
	}
	return out
}

// photoVisible says whether a given viewer may see this reader's photo.
// Approved: anyone who may see the profile. Pending: the reader and staff,
// nobody else — a classmate sees initials until it has been checked.
func photoVisible(s models.ProfileSettings, isSelf, isStaff bool) bool {
	switch s.PhotoStatus {
	case models.PhotoApproved:
		return s.PhotoURL != ""
	case models.PhotoPending:
		return s.PhotoURL != "" && (isSelf || isStaff)
	}
	return false
}

// GetProfileSettings backs the customise screen: the reader's current
// choices, plus the tables they are choosing from, so the client does not
// carry its own copy of the palette and cannot drift from the server's.
func GetProfileSettings(c *fiber.Ctx) error {
	uid, err := currentUserID(c)
	if err != nil {
		return c.Status(401).JSON(fiber.Map{"error": "Not signed in"})
	}
	s := settingsFor(uid)
	earned := earnedBadges(uid)

	banners := make([]fiber.Map, 0, len(models.Banners))
	for _, b := range models.Banners {
		banners = append(banners, fiber.Map{
			"key": b.Key, "bg": b.BG, "c1": b.C1, "c2": b.C2,
			"badge": b.Badge, "locked": b.Badge != "" && !earned[b.Badge],
		})
	}

	return c.JSON(fiber.Map{
		"settings": s,
		"colors":   models.AvatarColors,
		"banners":  banners,
	})
}

// PutProfileSettings saves the reader's choices. Anything unrecognised is
// refused rather than stored: these values are read straight into styles and
// into visibility decisions on other people's screens.
func PutProfileSettings(c *fiber.Ctx) error {
	uid, err := currentUserID(c)
	if err != nil {
		return c.Status(401).JSON(fiber.Map{"error": "Not signed in"})
	}

	var body struct {
		AvatarColor   *string `json:"avatar_color"`
		BannerKey     *string `json:"banner_key"`
		Visibility    *string `json:"visibility"`
		ShowReading   *bool   `json:"show_reading"`
		ShowFavorites *bool   `json:"show_favorites"`
		ShowReviews   *bool   `json:"show_reviews"`
		ShowWant      *bool   `json:"show_want"`
		ShowFinished  *bool   `json:"show_finished"`
	}
	if err := c.BodyParser(&body); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Could not read the request"})
	}

	s := settingsFor(uid)

	if body.AvatarColor != nil {
		if _, ok := models.AvatarColors[*body.AvatarColor]; !ok {
			return c.Status(400).JSON(fiber.Map{"error": "Unknown avatar colour"})
		}
		s.AvatarColor = *body.AvatarColor
	}
	if body.BannerKey != nil {
		b, ok := models.BannerByKey(*body.BannerKey)
		if !ok {
			return c.Status(400).JSON(fiber.Map{"error": "Unknown banner"})
		}
		// A locked banner is checked here, not only hidden in the client: the
		// request can be made without the screen.
		if b.Badge != "" && !earnedBadges(uid)[b.Badge] {
			return c.Status(403).JSON(fiber.Map{
				"error": "That banner has not been earned yet", "code": "BANNER_LOCKED",
			})
		}
		s.BannerKey = b.Key
	}
	if body.Visibility != nil {
		switch *body.Visibility {
		case models.VisibilityPrivate, models.VisibilityClass, models.VisibilitySchool:
			s.Visibility = *body.Visibility
		default:
			return c.Status(400).JSON(fiber.Map{"error": "Unknown visibility"})
		}
	}
	if body.ShowReading != nil {
		s.ShowReading = *body.ShowReading
	}
	if body.ShowFavorites != nil {
		s.ShowFavorites = *body.ShowFavorites
	}
	if body.ShowReviews != nil {
		s.ShowReviews = *body.ShowReviews
	}
	if body.ShowWant != nil {
		s.ShowWant = *body.ShowWant
	}
	if body.ShowFinished != nil {
		s.ShowFinished = *body.ShowFinished
	}

	if err := database.DB.Save(&s).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not save"})
	}
	return c.JSON(s)
}

// UploadProfilePhoto takes a reader's photo and puts it in the queue. It does
// not become their avatar: it becomes a PENDING photo that they and the
// librarian can see, and that is all, until somebody approves it.
func UploadProfilePhoto(c *fiber.Ctx) error {
	uid, err := currentUserID(c)
	if err != nil {
		return c.Status(401).JSON(fiber.Map{"error": "Not signed in"})
	}

	fh, err := c.FormFile("file")
	if err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "No file provided"})
	}
	if fh.Size > maxPhotoBytes {
		return c.Status(413).JSON(fiber.Map{
			"error": "That photo is larger than 5 MB", "code": "TOO_LARGE",
		})
	}
	ext := strings.ToLower(filepath.Ext(fh.Filename))
	if !photoExts[ext] {
		return c.Status(400).JSON(fiber.Map{
			"error": "Photos must be JPG or PNG", "code": "BAD_TYPE",
		})
	}

	if err := os.MkdirAll(photoDir, 0o755); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not prepare storage"})
	}
	// Never named from what the reader called the file, and not from their id
	// and the clock either. The directory is served statically, so until a
	// librarian has approved it the filename is the only thing stopping
	// another pupil from loading a photo that is still being checked — and a
	// user id plus a timestamp is guessable. 16 random bytes is not.
	buf := make([]byte, 16)
	if _, err := rand.Read(buf); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not save the photo"})
	}
	name := hex.EncodeToString(buf) + ext
	dest := filepath.Join(photoDir, name)
	if err := c.SaveFile(fh, dest); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not save the photo"})
	}

	s := settingsFor(uid)
	old := s.PhotoURL
	now := time.Now()
	s.PhotoURL = "/" + photoDir + "/" + name
	s.PhotoStatus = models.PhotoPending
	s.PhotoReason = ""
	s.PhotoAt = &now
	if err := database.DB.Save(&s).Error; err != nil {
		os.Remove(dest)
		return c.Status(500).JSON(fiber.Map{"error": "Could not save the photo"})
	}
	removeAvatarFile(old)

	return c.JSON(s)
}

// DeleteProfilePhoto is "go back to my initials", and it is also how a reader
// withdraws one that is still waiting or replaces one that was turned down.
func DeleteProfilePhoto(c *fiber.Ctx) error {
	uid, err := currentUserID(c)
	if err != nil {
		return c.Status(401).JSON(fiber.Map{"error": "Not signed in"})
	}
	s := settingsFor(uid)
	old := s.PhotoURL
	s.PhotoURL = ""
	s.PhotoStatus = models.PhotoNone
	s.PhotoReason = ""
	s.PhotoAt = nil
	if err := database.DB.Save(&s).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not save"})
	}
	removeAvatarFile(old)
	return c.JSON(s)
}

// removeAvatarFile deletes a stored avatar, refusing anything that is not one
// of ours. The path comes from our own column, but it is the kind of value
// that becomes a delete-anything bug the day something else writes to it.
func removeAvatarFile(url string) {
	if url == "" {
		return
	}
	prefix := "/" + photoDir + "/"
	if !strings.HasPrefix(url, prefix) {
		return
	}
	name := strings.TrimPrefix(url, prefix)
	if name == "" || strings.ContainsAny(name, `/\`) || strings.Contains(name, "..") {
		return
	}
	os.Remove(filepath.Join(photoDir, name))
}

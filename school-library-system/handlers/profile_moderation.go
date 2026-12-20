package handlers

import (
	"strconv"
	"strings"

	"github.com/gofiber/fiber/v2"

	"school-library-system/database"
	"school-library-system/models"
)

// The librarian's side of profile photos.
//
// A photo a child uploads is not shown to other children until somebody has
// looked at it. This is where that looking happens. Scoped to the caller's
// own school, like every other queue in the console: a librarian reviews
// their own pupils and nobody else's.

type photoRow struct {
	UserID    uint   `json:"user_id"`
	Name      string `json:"name"`
	ClassName string `json:"class_name"`
	PhotoURL  string `json:"photo_url"`
	Status    string `json:"status"`
	Reason    string `json:"reason"`
	UploadedA string `json:"uploaded_at"`
}

// GetPhotoQueue lists photos waiting to be checked. With ?state=all it also
// returns the ones already decided, so a librarian can look back at what they
// approved — and undo it if they got it wrong.
func GetPhotoQueue(c *fiber.Ctx) error {
	schoolID, err := callerSchoolID(c)
	if err != nil {
		if fe, ok := err.(*fiber.Error); ok {
			return c.Status(fe.Code).JSON(fiber.Map{"error": fe.Message})
		}
		return c.Status(403).JSON(fiber.Map{"error": "No school"})
	}

	where := "ps.photo_status = '" + models.PhotoPending + "'"
	if c.Query("state") == "all" {
		where = "ps.photo_status <> '" + models.PhotoNone + "'"
	}

	var rows []photoRow
	database.DB.Raw(`
		SELECT ps.user_id,
		       COALESCE(s.name, '')  AS name,
		       CASE WHEN s.grade > 0
		            THEN s.grade::text || COALESCE('-' || NULLIF(s.class_group, ''), '')
		            ELSE '' END      AS class_name,
		       ps.photo_url, ps.photo_status AS status,
		       COALESCE(ps.photo_reason, '') AS reason,
		       COALESCE(to_char(ps.photo_at, 'YYYY-MM-DD"T"HH24:MI:SSZ'), '') AS uploaded_a
		  FROM profile_settings ps
		  JOIN students s ON s.user_id = ps.user_id
		  JOIN branches b ON b.id = s.branch_id
		 WHERE b.school_id = ? AND `+where+`
		 ORDER BY ps.photo_at ASC NULLS LAST`, schoolID).Scan(&rows)

	if rows == nil {
		rows = []photoRow{}
	}
	return c.JSON(rows)
}

// DecidePhoto approves or rejects one. Rejecting carries a reason, because
// "qəbul edilmədi" on its own tells a child nothing about what to do next.
func DecidePhoto(c *fiber.Ctx) error {
	schoolID, err := callerSchoolID(c)
	if err != nil {
		if fe, ok := err.(*fiber.Error); ok {
			return c.Status(fe.Code).JSON(fiber.Map{"error": fe.Message})
		}
		return c.Status(403).JSON(fiber.Map{"error": "No school"})
	}
	id, _ := strconv.Atoi(c.Params("id"))
	if id <= 0 {
		return c.Status(400).JSON(fiber.Map{"error": "Which pupil?"})
	}

	var body struct {
		Decision string `json:"decision"` // approve | reject
		Reason   string `json:"reason"`
	}
	c.BodyParser(&body)

	// The pupil must be one of this librarian's own. Without this check the
	// id in the path would be enough to moderate another school's children.
	var mine int64
	database.DB.Table("students s").
		Joins("JOIN branches b ON b.id = s.branch_id").
		Where("s.user_id = ? AND b.school_id = ?", id, schoolID).Count(&mine)
	if mine == 0 {
		return c.Status(404).JSON(fiber.Map{"error": "No such pupil here"})
	}

	var s models.ProfileSettings
	if err := database.DB.First(&s, "user_id = ?", id).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Nothing to decide"})
	}
	// Any state but NONE: there has to be a photo to decide about. A decision
	// already made is not a reason to refuse — the whole point of ?state=all
	// is that a librarian can go back and change one they got wrong, in
	// either direction, and the queue offers exactly that button.
	if s.PhotoStatus == models.PhotoNone || s.PhotoURL == "" {
		return c.Status(409).JSON(fiber.Map{"error": "There is no photo to decide about"})
	}

	switch body.Decision {
	case "approve":
		s.PhotoStatus = models.PhotoApproved
		s.PhotoReason = ""
	case "reject":
		s.PhotoStatus = models.PhotoRejected
		s.PhotoReason = strings.TrimSpace(body.Reason)
		if len(s.PhotoReason) > 300 {
			s.PhotoReason = s.PhotoReason[:300]
		}
	default:
		return c.Status(400).JSON(fiber.Map{"error": "approve or reject"})
	}

	if err := database.DB.Save(&s).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not save"})
	}

	// The file stays on disk either way. A rejected photo is still the
	// child's to look at and replace, and the reader clearing it is what
	// deletes it — see DeleteProfilePhoto.
	//
	// Tell them. A child who uploaded a photo is waiting on an answer, and
	// without this the only way to learn of one is to go back and look.
	if s.PhotoStatus == models.PhotoApproved {
		notify(uint(id), models.NotifyPhotoApproved,
			models.NotifySubjectProfilePhoto, uint(id), nil)
	} else {
		notify(uint(id), models.NotifyPhotoRejected,
			models.NotifySubjectProfilePhoto, uint(id),
			map[string]any{"reason": s.PhotoReason})
	}
	return c.JSON(s)
}

package handlers

// Staff, after they are created: edited, removed, and moved from one role to
// another.
//
// Creating staff was spread across three files — AddLibrarian and AddManager
// in admin.go, AddTeacher in school.go — and what happened afterwards was
// uneven. A librarian and a school administrator could be renamed and removed;
// a teacher could only be created, because the dərslik screen that made them
// had no need for the rest. And nobody, at any level, could be moved between
// roles: a worker created as a librarian by mistake had to be deleted and
// built again, losing their account and everything hanging off it.
//
// WHY A ROLE CHANGE IS NOT AN UPDATE. A role in this system is two things at
// once: `users.role`, which the token carries and every gate reads, and a
// profile row in a per-role table — librarians, managers, teachers — which
// holds the name and the scope. Changing one without the other leaves an
// account that passes a gate and then cannot be scoped, or a profile nobody
// can reach. So the change below deletes one row, writes another and updates a
// third, in a transaction, and refuses the cases where it would have to guess.
//
// What it does NOT have to worry about is everything else the person has done.
// Loans, reservations, reviews, tickets, projects, challenges and notifications
// all reference the *user* id, which does not move. That is why a role change
// is possible at all, and why delete-and-recreate was never an adequate
// substitute for it.

import (
	"strconv"
	"strings"

	"school-library-system/database"
	"school-library-system/models"

	"github.com/gofiber/fiber/v2"
	"gorm.io/gorm"
)

/* ----------------------------------------------------------- teachers */

// UpdateTeacher renames a teacher and moves them between branches or subjects.
//
// Scoped like every other /teachers handler: schoolScope pins a school
// administrator to their own school and lets a platform admin name one.
func UpdateTeacher(c *fiber.Ctx) error {
	schoolID, err := schoolScope(c)
	if err != nil {
		return err
	}
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil || id <= 0 {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid ID format"})
	}

	var req struct {
		Name     string `json:"name"`
		Surname  string `json:"surname"`
		BranchID uint   `json:"branch_id"`
		Subject  string `json:"subject"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid Input"})
	}

	var t models.Teacher
	if err := database.DB.Where("user_id = ? AND school_id = ?", id, schoolID).
		First(&t).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Teacher not found"})
	}

	// The two name parts travel together — see models/names.go.
	if strings.TrimSpace(req.Name) != "" {
		t.Name, t.Surname = models.ComposeName(req.Name, req.Surname)
	}
	if req.BranchID != 0 {
		if !branchInSchool(req.BranchID, schoolID) {
			return c.Status(400).JSON(fiber.Map{"error": "That branch is not in this school"})
		}
		t.BranchID = req.BranchID
	}
	// Subject is a free-text label, and clearing it is a thing somebody may
	// legitimately want, so it is written whenever the field is present rather
	// than only when it is non-empty. BodyParser leaves an absent field at the
	// zero value, so a caller that omits it clears it; the console always
	// sends it.
	t.Subject = strings.TrimSpace(req.Subject)

	if err := database.DB.Save(&t).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not save"})
	}
	return c.JSON(t)
}

// RemoveTeacher deletes a teacher's profile and their login.
//
// It refuses while they have a textbook request the library has not finished
// with. Those are a queue somebody is working through, and a request whose
// requester has vanished is one the desk cannot complete or hand back —
// whereas a request already issued or closed is history, and history is
// allowed to outlive the account.
func RemoveTeacher(c *fiber.Ctx) error {
	schoolID, err := schoolScope(c)
	if err != nil {
		return err
	}
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil || id <= 0 {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid ID format"})
	}

	var t models.Teacher
	if err := database.DB.Where("user_id = ? AND school_id = ?", id, schoolID).
		First(&t).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Teacher not found"})
	}

	var open int64
	database.DB.Model(&models.TextbookRequest{}).
		Where("teacher_id = ? AND status IN ?", t.UserID, models.OpenRequestStatuses).
		Count(&open)
	if open > 0 {
		return c.Status(409).JSON(fiber.Map{
			"error": "This teacher has textbook requests the library has not finished with. " +
				"Close or cancel those first.",
			"code":          "HAS_OPEN_REQUESTS",
			"open_requests": open,
		})
	}

	if err := database.DB.Transaction(func(tx *gorm.DB) error {
		// Which classes they take is a link table, not a column, so it does
		// not cascade. Left behind, the rows would point at a user id that no
		// longer exists and the class dashboard would join to nothing.
		if err := tx.Exec("DELETE FROM classroom_teachers WHERE teacher_user_id = ?", t.UserID).Error; err != nil {
			return err
		}
		if err := tx.Unscoped().Delete(&models.Teacher{}, "user_id = ?", t.UserID).Error; err != nil {
			return err
		}
		return tx.Unscoped().Delete(&models.User{}, t.UserID).Error
	}); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not remove the teacher"})
	}

	return c.JSON(fiber.Map{"message": "Teacher removed"})
}

/* -------------------------------------------------------- role changes */

// staffRoles are the roles this endpoint will move somebody into or out of.
//
// `admin` is not among them, in either direction. A platform admin can see and
// delete every school on the installation, so that account is made and unmade
// at the command line by somebody with server access — cmd/createadmin — and
// not through a dropdown that one compromised admin session could use to mint
// another.
//
// `student` is not among them either, for a different reason: a reader is not
// staff mis-filed. Their loans, reservations, shelf, reviews, reading log and
// class membership all hang off the student row, and what should happen to a
// borrowed book when its borrower becomes a librarian is a question with a
// real answer that nobody has decided yet. Refusing is honest; guessing is not.
var staffRoles = map[string]bool{"librarian": true, "manager": true, "teacher": true}

// ChangeStaffRole moves a member of staff from one role to another.
//
//	PUT /admin/staff/:id/role   { "role": "...", "branch_id": n, "school_id": n, "subject": "..." }
//
// Platform admin only. A school administrator can create librarians and
// teachers, but promoting somebody *to* school administrator would let them
// make a peer, and demoting one would let them remove a peer's authority — so
// the whole operation sits one level up rather than being split into the half
// a manager could safely be trusted with.
//
// The destination's scope is required rather than inferred, because there is
// no honest default. A librarian becoming a school administrator loses their
// branch and gains a school; which school is only obvious when the install has
// one. A manager becoming a librarian needs a branch they never had.
func ChangeStaffRole(c *fiber.Ctx) error {
	id, err := strconv.Atoi(c.Params("id"))
	if err != nil || id <= 0 {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid ID format"})
	}

	var req struct {
		Role     string `json:"role"`
		BranchID uint   `json:"branch_id"`
		SchoolID uint   `json:"school_id"`
		Subject  string `json:"subject"`
	}
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid Input"})
	}
	target := strings.ToLower(strings.TrimSpace(req.Role))

	var user models.User
	if err := database.DB.First(&user, id).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "No such account"})
	}

	if !staffRoles[user.Role] {
		return c.Status(409).JSON(fiber.Map{
			"error": "Only a librarian, a school administrator or a teacher can be moved. " +
				"A platform admin is managed at the command line; a reader is not staff.",
			"code": "ROLE_NOT_MOVABLE", "current_role": user.Role,
		})
	}
	if !staffRoles[target] {
		return c.Status(400).JSON(fiber.Map{
			"error": "The new role must be librarian, manager or teacher.",
			"code":  "BAD_TARGET_ROLE",
		})
	}
	if target == user.Role {
		return c.Status(400).JSON(fiber.Map{
			"error": "They already have that role. Use the Edit button to change their branch or school.",
			"code":  "SAME_ROLE",
		})
	}

	// The name comes with them. Reading it from the old profile row is the
	// only way: the user row holds a name for platform admins alone.
	name, surname, err := staffName(user)
	if err != nil {
		return c.Status(409).JSON(fiber.Map{
			"error": "That account has no " + user.Role + " profile, so there is nothing to move. " +
				"It needs repairing by hand.",
			"code": "PROFILE_MISSING",
		})
	}

	// Where they are going. Both branches resolve to a (school, branch) pair,
	// with branch zero for a school administrator, so the writes below do not
	// each repeat the validation.
	var schoolID, branchID uint
	switch target {
	case "manager":
		schoolID = req.SchoolID
		if schoolID == 0 {
			return c.Status(400).JSON(fiber.Map{
				"error": "A school administrator needs a school.", "code": "SCHOOL_REQUIRED",
			})
		}
		var n int64
		database.DB.Model(&models.School{}).Where("id = ?", schoolID).Count(&n)
		if n == 0 {
			return c.Status(400).JSON(fiber.Map{"error": "No such school"})
		}
	default: // librarian, teacher
		branchID = req.BranchID
		if branchID == 0 {
			return c.Status(400).JSON(fiber.Map{
				"error": "A librarian and a teacher both belong to a branch.", "code": "BRANCH_REQUIRED",
			})
		}
		var br models.Branch
		if err := database.DB.First(&br, branchID).Error; err != nil {
			return c.Status(400).JSON(fiber.Map{"error": "No such branch"})
		}
		// The school follows the branch rather than being sent alongside it,
		// so the two cannot be submitted in disagreement.
		schoolID = br.SchoolID
	}

	// Leaving the teacher role with work outstanding is the one case that is
	// refused rather than resolved, for the same reason RemoveTeacher refuses
	// it: an open request belongs to somebody, and after this they would no
	// longer be a teacher who could be asked about it.
	if user.Role == "teacher" {
		var open int64
		database.DB.Model(&models.TextbookRequest{}).
			Where("teacher_id = ? AND status IN ?", user.ID, models.OpenRequestStatuses).
			Count(&open)
		if open > 0 {
			return c.Status(409).JSON(fiber.Map{
				"error": "They have textbook requests the library has not finished with. " +
					"Close or cancel those before changing their role.",
				"code": "HAS_OPEN_REQUESTS", "open_requests": open,
			})
		}
	}

	if err := database.DB.Transaction(func(tx *gorm.DB) error {
		// 1. The old profile row, and anything that hangs off the role rather
		//    than off the person.
		switch user.Role {
		case "librarian":
			if err := tx.Unscoped().Delete(&models.Librarian{}, "user_id = ?", user.ID).Error; err != nil {
				return err
			}
		case "manager":
			if err := tx.Unscoped().Delete(&models.Manager{}, "user_id = ?", user.ID).Error; err != nil {
				return err
			}
		case "teacher":
			// Which classes they take is a property of being a teacher, so it
			// does not survive the move. A link table does not cascade.
			if err := tx.Exec("DELETE FROM classroom_teachers WHERE teacher_user_id = ?", user.ID).Error; err != nil {
				return err
			}
			if err := tx.Unscoped().Delete(&models.Teacher{}, "user_id = ?", user.ID).Error; err != nil {
				return err
			}
		}

		// 2. The new one.
		switch target {
		case "librarian":
			if err := tx.Create(&models.Librarian{
				UserID: user.ID, Name: name, Surname: surname,
				SchoolID: schoolID, BranchID: branchID,
			}).Error; err != nil {
				return err
			}
		case "manager":
			if err := tx.Create(&models.Manager{
				UserID: user.ID, Name: name, Surname: surname, SchoolID: schoolID,
			}).Error; err != nil {
				return err
			}
		case "teacher":
			if err := tx.Create(&models.Teacher{
				UserID: user.ID, Name: name, Surname: surname,
				SchoolID: schoolID, BranchID: branchID,
				Subject: strings.TrimSpace(req.Subject),
			}).Error; err != nil {
				return err
			}
		}

		// 3. The role the token will carry next time they sign in.
		return tx.Model(&models.User{}).Where("id = ?", user.ID).
			Update("role", target).Error
	}); err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not change the role: " + err.Error()})
	}

	// Their current token still says the old role and will until it expires or
	// they sign in again. Saying so is the difference between "it did not work"
	// and "it has worked and they need to sign in again".
	return c.JSON(fiber.Map{
		"message":   "Role changed",
		"user_id":   user.ID,
		"from":      user.Role,
		"to":        target,
		"school_id": schoolID,
		"branch_id": branchID,
		"note":      "They must sign out and back in before the new role takes effect for them.",
	})
}

// staffName reads the name off whichever profile table the role lives in.
func staffName(u models.User) (string, string, error) {
	switch u.Role {
	case "librarian":
		var p models.Librarian
		if err := database.DB.Where("user_id = ?", u.ID).First(&p).Error; err != nil {
			return "", "", err
		}
		return p.Name, p.Surname, nil
	case "manager":
		var p models.Manager
		if err := database.DB.Where("user_id = ?", u.ID).First(&p).Error; err != nil {
			return "", "", err
		}
		return p.Name, p.Surname, nil
	case "teacher":
		var p models.Teacher
		if err := database.DB.Where("user_id = ?", u.ID).First(&p).Error; err != nil {
			return "", "", err
		}
		return p.Name, p.Surname, nil
	}
	return u.Name, u.Surname, nil
}

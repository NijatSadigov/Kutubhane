package handlers

import (
	"school-library-system/database"
	"school-library-system/models"
	"strconv"

	"github.com/gofiber/fiber/v2"
	"golang.org/x/crypto/bcrypt"
)

// --- SCHOOL MANAGEMENT ---

func CreateSchool(c *fiber.Ctx) error {
	type SchoolReq struct {
		Name    string `json:"name"`
		Address string `json:"address"`
	}

	var req SchoolReq
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).SendString("Invalid Input")
	}

	school := models.School{
		Name:    req.Name,
		Address: req.Address,
	}

	if err := database.DB.Create(&school).Error; err != nil {
		return c.Status(500).SendString("Could not create school")
	}

	return c.JSON(school)
}

func GetSchoolDetails(c *fiber.Ctx) error {
	id := c.Params("id")
	var school models.School
	if err := database.DB.Preload("Branches").First(&school, id).Error; err != nil {
		return c.SendStatus(404)
	}
	return c.JSON(school)
}

// --- BRANCH MANAGEMENT ---

func CreateBranch(c *fiber.Ctx) error {
	var branch models.Branch
	if err := c.BodyParser(&branch); err != nil {
		return c.Status(400).SendString("Invalid Input")
	}

	if err := database.DB.Create(&branch).Error; err != nil {
		return c.Status(500).SendString("Could not create branch")
	}

	database.SeedDefaultStatusesForBranch(branch.ID)

	return c.JSON(branch)
}

func UpdateBranch(c *fiber.Ctx) error {
	id := c.Params("id")
	var branch models.Branch
	if err := database.DB.First(&branch, id).Error; err != nil {
		return c.SendStatus(404)
	}

	type UpdateReq struct {
		Name string `json:"name"`
	}
	var req UpdateReq
	if err := c.BodyParser(&req); err != nil {
		return c.SendStatus(400)
	}

	branch.Name = req.Name
	database.DB.Save(&branch)
	return c.JSON(branch)
}

func DeleteBranch(c *fiber.Ctx) error {
	id := c.Params("id")

	tx := database.DB.Begin()

	tx.Model(&models.Student{}).Where("branch_id = ?", id).Update("branch_id", 0)

	tx.Delete(&models.Book{}, "branch_id = ?", id)

	if err := tx.Delete(&models.Branch{}, id).Error; err != nil {
		tx.Rollback()
		return c.Status(500).SendString("Could not delete branch")
	}

	tx.Commit()
	return c.JSON(fiber.Map{"message": "Branch deleted. Students unlinked."})
}

// --- LIBRARIAN MANAGEMENT ---

func AddLibrarian(c *fiber.Ctx) error {
	type LibReq struct {
		Name     string `json:"name"`
		Surname  string `json:"surname"`
		Email    string `json:"email"`
		Password string `json:"password"`
		SchoolID uint   `json:"school_id"`
		BranchID uint   `json:"branch_id"`
	}
	var req LibReq
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).SendString("Invalid Input")
	}

	hashedPwd, _ := bcrypt.GenerateFromPassword([]byte(req.Password), 14)
	tx := database.DB.Begin()

	user := models.User{Email: req.Email, Password: hashedPwd, Role: "librarian"}
	if err := tx.Create(&user).Error; err != nil {
		tx.Rollback()
		return c.Status(500).JSON(fiber.Map{"error": "Email exists"})
	}

	// Name is the full display name, Surname the sortable part of it; a caller
	// that sends only `name` keeps the behaviour it had before Surname
	// existed. See models/names.go.
	fullName, surname := models.ComposeName(req.Name, req.Surname)
	lib := models.Librarian{
		UserID:   user.ID,
		Name:     fullName,
		Surname:  surname,
		SchoolID: req.SchoolID,
		BranchID: req.BranchID,
	}
	if err := tx.Create(&lib).Error; err != nil {
		tx.Rollback()
		return c.Status(500).JSON(fiber.Map{"error": "Profile Error"})
	}
	tx.Commit()
	return c.JSON(user)
}

func RemoveLibrarian(c *fiber.Ctx) error {
	idParam := c.Params("id")

	if _, err := strconv.Atoi(idParam); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid ID format"})
	}

	var lib models.Librarian
	if err := database.DB.Where("user_id = ?", idParam).First(&lib).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Librarian not found"})
	}

	if lib.UserID != 0 {
		database.DB.Unscoped().Delete(&models.User{}, lib.UserID)
	}

	database.DB.Unscoped().Delete(&lib)

	return c.JSON(fiber.Map{"message": "Librarian deleted successfully"})
}

func UpdateLibrarian(c *fiber.Ctx) error {
	idParam := c.Params("id")

	if _, err := strconv.Atoi(idParam); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid ID format"})
	}

	type UpdateLibReq struct {
		Name     string `json:"name"`
		Surname  string `json:"surname"`
		BranchID uint   `json:"branch_id"`
		SchoolID uint   `json:"school_id"`
	}
	var req UpdateLibReq
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).SendString("Invalid Input")
	}

	var lib models.Librarian
	if err := database.DB.First(&lib, idParam).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Librarian not found"})
	}

	// The two name parts travel together: a request that carries a name sets
	// both, so clearing a surname is sending the name without one. Sending
	// neither leaves the pair alone, which is what the branch-only edits do.
	if req.Name != "" {
		lib.Name, lib.Surname = models.ComposeName(req.Name, req.Surname)
	}
	if req.BranchID != 0 {
		lib.BranchID = req.BranchID
	}
	if req.SchoolID != 0 {
		lib.SchoolID = req.SchoolID
	}

	database.DB.Save(&lib)
	return c.JSON(lib)
}

// --- MANAGER MANAGEMENT (admin) ---

// AddManager provisions a manager account (login + profile) for a school.
func AddManager(c *fiber.Ctx) error {
	type ManagerReq struct {
		Name     string `json:"name"`
		Surname  string `json:"surname"`
		Email    string `json:"email"`
		Password string `json:"password"`
		SchoolID uint   `json:"school_id"`
	}
	var req ManagerReq
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).SendString("Invalid Input")
	}
	if req.SchoolID == 0 {
		return c.Status(400).JSON(fiber.Map{"error": "A school is required"})
	}

	hashedPwd, _ := bcrypt.GenerateFromPassword([]byte(req.Password), 14)
	tx := database.DB.Begin()

	user := models.User{Email: req.Email, Password: hashedPwd, Role: "manager"}
	if err := tx.Create(&user).Error; err != nil {
		tx.Rollback()
		return c.Status(500).JSON(fiber.Map{"error": "Email exists"})
	}

	fullName, surname := models.ComposeName(req.Name, req.Surname)
	mgr := models.Manager{
		UserID:   user.ID,
		Name:     fullName,
		Surname:  surname,
		SchoolID: req.SchoolID,
	}
	if err := tx.Create(&mgr).Error; err != nil {
		tx.Rollback()
		return c.Status(500).JSON(fiber.Map{"error": "Profile Error"})
	}
	tx.Commit()
	return c.JSON(user)
}

// UpdateManager edits a manager's name (and optionally reassigns their school).
func UpdateManager(c *fiber.Ctx) error {
	idParam := c.Params("id")
	if _, err := strconv.Atoi(idParam); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid ID format"})
	}

	type UpdateReq struct {
		Name     string `json:"name"`
		Surname  string `json:"surname"`
		SchoolID uint   `json:"school_id"`
	}
	var req UpdateReq
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).SendString("Invalid Input")
	}

	var mgr models.Manager
	if err := database.DB.Where("user_id = ?", idParam).First(&mgr).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Manager not found"})
	}

	if req.Name != "" {
		mgr.Name, mgr.Surname = models.ComposeName(req.Name, req.Surname)
	}
	if req.SchoolID != 0 {
		mgr.SchoolID = req.SchoolID
	}

	database.DB.Save(&mgr)
	return c.JSON(mgr)
}

// RemoveManager deletes a manager's profile and login.
func RemoveManager(c *fiber.Ctx) error {
	idParam := c.Params("id")
	if _, err := strconv.Atoi(idParam); err != nil {
		return c.Status(400).JSON(fiber.Map{"error": "Invalid ID format"})
	}

	var mgr models.Manager
	if err := database.DB.Where("user_id = ?", idParam).First(&mgr).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "Manager not found"})
	}

	if mgr.UserID != 0 {
		database.DB.Unscoped().Delete(&models.User{}, mgr.UserID)
	}
	database.DB.Unscoped().Delete(&mgr)

	return c.JSON(fiber.Map{"message": "Manager deleted successfully"})
}

// --- GENERAL QUERIES ---

func DeleteSchool(c *fiber.Ctx) error {
	id := c.Params("id")

	if err := database.DB.Delete(&models.School{}, id).Error; err != nil {
		return c.Status(500).JSON(fiber.Map{"error": "Could not delete school"})
	}

	return c.JSON(fiber.Map{"message": "School deleted"})
}

func GetAllSchools(c *fiber.Ctx) error {
	var schools []models.School

	if err := database.DB.
		Preload("Branches").
		Preload("Branches.Librarians").
		Preload("Branches.Librarians.User").
		Preload("Managers").
		Preload("Managers.User").
		Find(&schools).Error; err != nil {
		return c.Status(500).SendString("Database Error")
	}

	// Preload leaves the computed student_count at zero — see
	// fillBranchStudentCounts in manager.go.
	refs := []*models.Branch{}
	for i := range schools {
		for j := range schools[i].Branches {
			refs = append(refs, &schools[i].Branches[j])
		}
	}
	fillBranchStudentCounts(refs)

	return c.JSON(schools)
}

func UpdateSchool(c *fiber.Ctx) error {
	id := c.Params("id")

	type UpdateReq struct {
		Name    string `json:"name"`
		Address string `json:"address"`
	}
	var req UpdateReq
	if err := c.BodyParser(&req); err != nil {
		return c.Status(400).SendString("Invalid Input")
	}

	var school models.School
	if err := database.DB.First(&school, id).Error; err != nil {
		return c.Status(404).SendString("School not found")
	}

	if req.Name != "" {
		school.Name = req.Name
	}
	if req.Address != "" {
		school.Address = req.Address
	}

	database.DB.Save(&school)
	return c.JSON(school)
}

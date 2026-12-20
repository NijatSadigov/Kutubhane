package handlers

import (
	"strconv"

	"github.com/gofiber/fiber/v2"

	"school-library-system/database"
	"school-library-system/models"
)

// Somebody else's profile.
//
// This is the only place a reader's shelf is built for a person who is not
// the reader, so it is the only place the visibility settings have teeth.
// The rule that shapes the whole file: nothing is added to the answer unless
// a toggle says it may be. Not fetched and filtered on the client, not sent
// and hidden by CSS — not fetched at all.
//
// Four things are never in the answer whatever anyone sets, because there is
// no switch for them on the customise screen: statistics, reading level,
// goal, diary, notes, and library debts. A child cannot choose to show
// another child how far behind they are.

type publicShelfBook struct {
	WorkID    uint   `json:"work_id"`
	EditionID uint   `json:"edition_id"`
	Title     string `json:"title"`
	Author    string `json:"author"`
	CoverURL  string `json:"cover_url"`
}

// visibleTo says whether viewer may open owner's profile at all.
//
// Staff always may: a teacher or librarian answering for what a child's
// profile shows the school has to be able to look at it. For pupils it is
// the owner's own setting, and the two of them being in the same school is a
// precondition of every level — there is no cross-school visibility here,
// and the alliance sharing rules that might one day allow it do not exist.
func visibleTo(owner models.Student, s models.ProfileSettings, viewerID uint, viewerIsStaff bool, sameSchool, sameClass bool) bool {
	if viewerID == owner.UserID {
		return true
	}
	if !sameSchool {
		return false
	}
	if viewerIsStaff {
		return true
	}
	switch s.Visibility {
	case models.VisibilitySchool:
		return true
	case models.VisibilityClass:
		return sameClass
	}
	return false
}

// GetPublicProfile is a reader's profile as somebody else sees it.
func GetPublicProfile(c *fiber.Ctx) error {
	viewerID, err := currentUserID(c)
	if err != nil {
		return c.Status(401).JSON(fiber.Map{"error": "Not signed in"})
	}
	id, _ := strconv.Atoi(c.Params("id"))
	if id <= 0 {
		return c.Status(400).JSON(fiber.Map{"error": "Which reader?"})
	}

	var owner models.Student
	if err := database.DB.First(&owner, "user_id = ?", id).Error; err != nil {
		return c.Status(404).JSON(fiber.Map{"error": "No such reader"})
	}

	// The viewer's own standing: same school, same class, and whether they
	// are staff. A 404 rather than a 403 when they may not look — "this
	// profile exists but is closed to you" is itself something to learn
	// about a classmate.
	var viewerRole string
	database.DB.Model(&models.User{}).Where("id = ?", viewerID).Pluck("role", &viewerRole)
	isStaff := viewerRole == "teacher" || viewerRole == "librarian" ||
		viewerRole == "manager" || viewerRole == "admin"

	ownerSchool := schoolOfBranch(owner.BranchID)
	sameSchool := false
	sameClass := false
	if isStaff {
		if sid, err := callerSchoolID(c); err == nil {
			sameSchool = sid == ownerSchool
		}
	} else {
		var viewer models.Student
		if err := database.DB.First(&viewer, "user_id = ?", viewerID).Error; err == nil {
			sameSchool = schoolOfBranch(viewer.BranchID) == ownerSchool
			sameClass = sameSchool && viewer.Grade == owner.Grade &&
				viewer.ClassGroup == owner.ClassGroup
		}
	}

	s := settingsFor(owner.UserID)
	if !visibleTo(owner, s, viewerID, isStaff, sameSchool, sameClass) {
		return c.Status(404).JSON(fiber.Map{
			"error": "No such reader", "code": "NOT_VISIBLE",
		})
	}

	self := viewerID == owner.UserID
	class := ""
	if owner.Grade > 0 {
		class = strconv.Itoa(owner.Grade)
		if owner.ClassGroup != "" {
			class += "-" + owner.ClassGroup
		}
	}

	out := fiber.Map{
		"user_id":      owner.UserID,
		"name":         owner.Name,
		"class_name":   class,
		"bio":          owner.Bio,
		"avatar_color": s.AvatarColor,
		// Resolved here, not looked up again in the client. The palette and
		// the banner table live in models/profile.go and validate what gets
		// saved; a second copy in the frontend is a copy that drifts.
		"avatar_hex": models.AvatarColors[s.AvatarColor],
		"banner":     bannerOf(s.BannerKey),
		// Only an approved photo reaches another pupil. One still waiting is
		// the child's own business and the desk's.
		"photo_url": func() string {
			if photoVisible(s, self, isStaff) {
				return s.PhotoURL
			}
			return ""
		}(),
		"is_self": self,
		// So the owner previewing their own profile sees what is switched
		// off as well as what is on.
		"shows": fiber.Map{
			"reading": s.ShowReading, "favorites": s.ShowFavorites,
			"reviews": s.ShowReviews, "want": s.ShowWant, "finished": s.ShowFinished,
		},
	}

	if s.ShowReading {
		out["reading"] = publicReading(owner.UserID)
	}
	if s.ShowFavorites {
		out["favorites"] = publicShelf(owner.UserID, "favorite")
	}
	if s.ShowWant {
		out["want"] = publicShelf(owner.UserID, models.ShelfWant)
	}
	if s.ShowFinished {
		out["finished"] = publicFinished(owner.UserID)
	}
	if s.ShowReviews {
		out["reviews"] = publicReviews(owner.UserID, viewerID)
	}

	// Badges are the one thing with no toggle and no privacy question: they
	// are awards, and a shelf of them is the point of earning them.
	out["badges"] = publicBadges(owner.UserID)

	return c.JSON(out)
}

func schoolOfBranch(branchID uint) uint {
	var schoolID uint
	database.DB.Model(&models.Branch{}).Where("id = ?", branchID).Pluck("school_id", &schoolID)
	return schoolID
}

// publicShelf is one shelf of a reader's, as books. `kind` is a shelf status
// or the literal "favorite".
func publicShelf(uid uint, kind string) []publicShelfBook {
	q := database.DB.Table("shelf_items si").
		Select(`si.work_id, w.title, COALESCE(a.name,'') AS author`).
		Joins("JOIN works w ON w.id = si.work_id").
		Joins("LEFT JOIN catalog_authors a ON a.id = w.author_id").
		Where("si.user_id = ?", uid)
	if kind == "favorite" {
		q = q.Where("si.favorite = true")
	} else {
		q = q.Where("si.status = ?", kind)
	}
	var rows []publicShelfBook
	q.Order("si.updated_at desc").Limit(60).Scan(&rows)
	return withEditions(rows)
}

// publicFinished is the books a reader has finished, one entry per book
// however many times they read it. A visitor has no business with the count.
func publicFinished(uid uint) []publicShelfBook {
	var rows []publicShelfBook
	database.DB.Raw(`
		SELECT DISTINCT ON (e.work_id)
		       e.work_id, w.title, COALESCE(a.name,'') AS author
		  FROM loans l
		  JOIN book_copies bc ON bc.id = l.book_copy_id
		  JOIN books b        ON b.id = bc.book_id
		  JOIN editions e     ON e.id = b.edition_id
		  JOIN works w        ON w.id = e.work_id
		  LEFT JOIN catalog_authors a ON a.id = w.author_id
		 WHERE l.student_id = ? AND l.return_date IS NOT NULL
		 ORDER BY e.work_id, l.return_date DESC
		 LIMIT 60`, uid).Scan(&rows)
	return withEditions(rows)
}

// publicReading is what they are reading now — the book, never the progress.
// How far through a child is belongs with the statistics, behind the padlock.
func publicReading(uid uint) []publicShelfBook {
	var rows []publicShelfBook
	database.DB.Raw(`
		SELECT e.work_id, w.title, COALESCE(a.name,'') AS author
		  FROM loans l
		  JOIN book_copies bc ON bc.id = l.book_copy_id
		  JOIN books b        ON b.id = bc.book_id
		  JOIN editions e     ON e.id = b.edition_id
		  JOIN works w        ON w.id = e.work_id
		  LEFT JOIN catalog_authors a ON a.id = w.author_id
		 WHERE l.student_id = ? AND l.return_date IS NULL
		 ORDER BY l.issue_date DESC
		 LIMIT 20`, uid).Scan(&rows)
	return withEditions(rows)
}

// withEditions fills in a cover and a linkable edition for each work, the
// same way review cards do.
func withEditions(rows []publicShelfBook) []publicShelfBook {
	if len(rows) == 0 {
		return []publicShelfBook{}
	}
	ids := make([]uint, 0, len(rows))
	for _, r := range rows {
		ids = append(ids, r.WorkID)
	}
	_, covers, editions := workCards(ids)
	for i := range rows {
		rows[i].CoverURL = covers[rows[i].WorkID]
		rows[i].EditionID = editions[rows[i].WorkID]
	}
	return rows
}

// publicReviews is their reviews, minus any a moderator has hidden. A visitor
// sees what the school sees.
func publicReviews(uid, viewerID uint) []fiber.Map {
	var reviews []models.Review
	database.DB.Where("user_id = ? AND hidden = false", uid).
		Order("created_at desc").Limit(20).Find(&reviews)
	views := decorateReviews(reviews, viewerID, false)
	ids := make([]uint, 0, len(views))
	for _, v := range views {
		ids = append(ids, v.WorkID)
	}
	titles, covers, editions := workCards(ids)
	out := make([]fiber.Map, 0, len(views))
	for _, v := range views {
		out = append(out, fiber.Map{
			"review": v, "book_title": titles[v.WorkID],
			"cover_url": covers[v.WorkID], "edition_id": editions[v.WorkID],
		})
	}
	return out
}

func publicBadges(uid uint) []fiber.Map {
	var rows []struct {
		Code   string
		Name   string
		Icon   string
		Pinned bool
	}
	database.DB.Table("user_badges ub").
		Select("b.code, b.name, COALESCE(b.icon,'') AS icon, ub.pinned").
		Joins("JOIN badges b ON b.id = ub.badge_id").
		Where("ub.user_id = ?", uid).
		Order("ub.pinned desc, ub.created_at desc").Limit(12).Scan(&rows)
	out := make([]fiber.Map, 0, len(rows))
	for _, r := range rows {
		out = append(out, fiber.Map{
			"code": r.Code, "name": r.Name, "icon": r.Icon, "pinned": r.Pinned,
		})
	}
	return out
}

func bannerOf(key string) fiber.Map {
	b, ok := models.BannerByKey(key)
	if !ok {
		b = models.Banners[0]
	}
	return fiber.Map{"key": b.Key, "bg": b.BG, "c1": b.C1, "c2": b.C2}
}

// openProfiles answers, for a batch of authors at once, the question a
// review card needs: may this viewer open that reader's profile?
//
// It exists so a name is only a link when the link leads somewhere. The
// feed is school-wide while the default visibility is class-only, so
// without this most names would be doors that open onto "not available"
// — which is a worse answer than a name that was never a link.
//
// Same rule as visibleTo, applied in two queries instead of one per row.
func openProfiles(viewerID uint, authorIDs []uint) map[uint]bool {
	open := map[uint]bool{}
	if len(authorIDs) == 0 {
		return open
	}

	var viewerRole string
	database.DB.Model(&models.User{}).Where("id = ?", viewerID).Pluck("role", &viewerRole)
	isStaff := viewerRole == "teacher" || viewerRole == "librarian" ||
		viewerRole == "manager" || viewerRole == "admin"

	var owners []models.Student
	database.DB.Where("user_id IN ?", authorIDs).Find(&owners)
	if len(owners) == 0 {
		return open
	}

	// One settings row per author, defaults filled in for those who have
	// never opened the customise screen.
	var rows []models.ProfileSettings
	database.DB.Where("user_id IN ?", authorIDs).Find(&rows)
	settings := make(map[uint]models.ProfileSettings, len(rows))
	for _, r := range rows {
		settings[r.UserID] = r
	}

	// Staff see the whole of their own school; a pupil is placed by their
	// own branch and class.
	var viewer models.Student
	viewerSchool := uint(0)
	hasViewer := false
	if isStaff {
		var lib models.Librarian
		if err := database.DB.First(&lib, "user_id = ?", viewerID).Error; err == nil {
			viewerSchool = schoolOfBranch(lib.BranchID)
		} else {
			var tch models.Teacher
			if err := database.DB.First(&tch, "user_id = ?", viewerID).Error; err == nil {
				viewerSchool = schoolOfBranch(tch.BranchID)
			}
		}
	} else if err := database.DB.First(&viewer, "user_id = ?", viewerID).Error; err == nil {
		viewerSchool = schoolOfBranch(viewer.BranchID)
		hasViewer = true
	}

	for _, owner := range owners {
		s, ok := settings[owner.UserID]
		if !ok {
			s = models.ProfileSettings{UserID: owner.UserID, Visibility: models.VisibilityClass}
		}
		ownerSchool := schoolOfBranch(owner.BranchID)
		sameSchool := viewerSchool != 0 && viewerSchool == ownerSchool
		sameClass := hasViewer && sameSchool &&
			viewer.Grade == owner.Grade && viewer.ClassGroup == owner.ClassGroup
		open[owner.UserID] = visibleTo(owner, s, viewerID, isStaff, sameSchool, sameClass)
	}
	return open
}

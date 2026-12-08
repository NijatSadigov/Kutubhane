package main

import (
	"fmt"
	"strings"
	"time"

	"gorm.io/gorm"

	"school-library-system/database"
	"school-library-system/models"
)

// The classes the demo school runs. Two parallel groups in the lower grades
// and one in the upper, which is the shape of a real lycée and gives the
// class-against-class standings something uneven to rank.
var classPlan = []struct {
	Grade  int
	Letter string
}{
	{5, "A"}, {5, "B"},
	{6, "A"}, {6, "B"},
	{7, "A"}, {7, "B"},
	{8, "A"},
	{9, "A"},
	{10, "A"},
	{11, "A"},
}

/* ------------------------------------------------------- the calendar */

// seedCalendar makes the dərs ili every textbook issue is stamped with, and
// the curriculum the subjects come from.
//
// It also adopts a classroom left without a year. The deployment has one of
// those — a 5-A created before any academic year existed — and a classroom
// with no year is invisible to the textbook screens that filter by it.
func (s *seeder) seedCalendar() error {
	label := academicYearLabel(time.Now())

	err := s.tx.Where("school_id = ? AND label = ?", s.school.ID, label).First(&s.year).Error
	if err == gorm.ErrRecordNotFound {
		// September to June, the Azerbaijani school year.
		start := time.Date(startYear(time.Now()), 9, 15, 0, 0, 0, 0, time.UTC)
		s.year = models.AcademicYear{
			SchoolID:  s.school.ID,
			Label:     label,
			StartsOn:  start,
			EndsOn:    start.AddDate(0, 9, 0),
			IsCurrent: true,
		}
		if err := s.tx.Create(&s.year).Error; err != nil {
			return err
		}
		s.made("dərs ili", 1)
	} else if err != nil {
		return err
	}

	// Exactly one year per school is current; the handlers keep that true and
	// so must this.
	if !s.year.IsCurrent {
		if err := s.tx.Model(&models.AcademicYear{}).
			Where("school_id = ?", s.school.ID).
			Update("is_current", false).Error; err != nil {
			return err
		}
		if err := s.tx.Model(&s.year).Update("is_current", true).Error; err != nil {
			return err
		}
	}

	for _, name := range subjectNames {
		var sub models.Subject
		key := subjectKey(name)
		err := s.tx.Where("school_id = ? AND name_key = ?", s.school.ID, key).First(&sub).Error
		if err == gorm.ErrRecordNotFound {
			sub = models.Subject{SchoolID: s.school.ID, Name: name, NameKey: key}
			if err := s.tx.Create(&sub).Error; err != nil {
				return err
			}
			s.made("fənn", 1)
		} else if err != nil {
			return err
		}
		s.subjects[name] = &sub
	}

	// A classroom nobody gave a year to.
	res := s.tx.Model(&models.Classroom{}).
		Where("school_id = ? AND academic_year_id IS NULL", s.school.ID).
		Update("academic_year_id", s.year.ID)
	if res.Error != nil {
		return res.Error
	}
	if res.RowsAffected > 0 {
		s.made("sinif, dərs ilinə bağlandı", int(res.RowsAffected))
	}
	return nil
}

// seedBranchLists makes the lists that belong to the shelf rather than to the
// school: the copy statuses the desk moves a book between, and the conditions
// a copy can be in.
//
// The statuses are seeded by the app itself when a branch is made, so normally
// there is nothing to do; the conditions are not, and the catalogue's
// condition column is blank without them.
func (s *seeder) seedBranchLists() error {
	database.SeedDefaultStatusesForBranchTx(s.tx, s.branch.ID)
	database.EnsureExpiredReservationStatusTx(s.tx, s.branch.ID)

	for _, name := range conditionNames {
		var cond models.CopyCondition
		err := s.tx.Where("branch_id = ? AND name = ?", s.branch.ID, name).First(&cond).Error
		if err == gorm.ErrRecordNotFound {
			cond = models.CopyCondition{BranchID: s.branch.ID, Name: name}
			if err := s.tx.Create(&cond).Error; err != nil {
				return err
			}
			s.made("nüsxə vəziyyəti", 1)
		} else if err != nil {
			return err
		}
		s.conditions = append(s.conditions, cond)
	}

	// Cache the status ids every later stage needs. Missing ones are left at
	// zero and the stages that need them say so rather than writing a dangling
	// reference.
	get := func(table, code string) uint {
		var id uint
		s.tx.Table(table).Where("branch_id = ? AND code = ?", s.branch.ID, code).Limit(1).Pluck("id", &id)
		return id
	}
	s.statuses.copyAvailable = get("copy_statuses", "AVAILABLE")
	s.statuses.copyLoaned = get("copy_statuses", "LOANED")
	s.statuses.copyReserved = get("copy_statuses", "RESERVED")
	s.statuses.loanActive = get("loan_statuses", "ACTIVE")
	s.statuses.loanReturned = get("loan_statuses", "RETURNED")
	s.statuses.resPending = get("reservation_statuses", "PENDING")
	s.statuses.resApproved = get("reservation_statuses", "APPROVED")
	s.statuses.resCompleted = get("reservation_statuses", "COMPLETED")

	if s.statuses.copyAvailable == 0 || s.statuses.loanActive == 0 {
		return fmt.Errorf("branch %d has no AVAILABLE copy status or no ACTIVE loan status; "+
			"the app seeds those when a branch is created, so something is wrong with branch %d itself",
			s.branch.ID, s.branch.ID)
	}
	return nil
}

/* ----------------------------------------------------- the classrooms */

func (s *seeder) seedClassrooms() error {
	for _, p := range classPlan {
		var c models.Classroom
		err := s.tx.Where("branch_id = ? AND grade = ? AND letter = ?", s.branch.ID, p.Grade, p.Letter).
			First(&c).Error
		if err == gorm.ErrRecordNotFound {
			c = models.Classroom{
				BranchID:       s.branch.ID,
				SchoolID:       s.school.ID,
				Grade:          p.Grade,
				Letter:         p.Letter,
				AcademicYearID: &s.year.ID,
			}
			if err := s.tx.Create(&c).Error; err != nil {
				return err
			}
			s.made("sinif", 1)
		} else if err != nil {
			return err
		}
		s.classrooms = append(s.classrooms, c)
	}
	return nil
}

/* ----------------------------------------------------------- the staff */

// seedStaff makes the two accounts the staff side is run from.
//
// Without them a demo cannot reach that side at all. Kataloq, issuing and
// returns are gated to a librarian (BRANCH_DESK in the front end's nav table),
// and the school screens to a manager, so the only accounts that open them are
// the real ones a school was handed by hand — and those have a password the
// seeder does not know and must not change.
//
// The profile matters as much as the role. A user row saying "librarian" with
// no row in librarians passes the IsLibrarian gate and then 403s on every
// branch-scoped endpoint behind it, because each one asks for the caller's
// librarian profile to find the branch. That looks like a broken deployment
// rather than a missing row, which is exactly the wrong thing to be debugging
// ten minutes before a presentation.
func (s *seeder) seedStaff() error {
	for _, m := range demoStaff {
		name, surname := models.ComposeName(m.Given, m.Surname)
		email := m.Local + "@" + s.opt.domain

		user, fresh, err := s.ensureUser(email, m.Role, name, surname)
		if err != nil {
			return err
		}
		if fresh {
			s.made(m.Label, 1)
		}

		// The address was already in use by somebody else's account.
		// ensureUser leaves that account exactly as it is, including its role,
		// so attaching a librarian profile here would be a profile for a role
		// it does not hold — a screen the rail offers and the API refuses.
		// Say so and move on; nothing else in the seeder depends on these two.
		if user.Role != m.Role {
			fmt.Printf("  %s is already a %s account — left alone, no %s profile made\n",
				email, user.Role, m.Role)
			continue
		}

		switch m.Role {
		case "librarian":
			var lib models.Librarian
			err = s.tx.Where("user_id = ?", user.ID).First(&lib).Error
			if err == gorm.ErrRecordNotFound {
				lib = models.Librarian{
					UserID:   user.ID,
					Name:     name,
					Surname:  surname,
					BranchID: s.branch.ID,
					SchoolID: s.school.ID,
				}
				if err := s.tx.Create(&lib).Error; err != nil {
					return err
				}
			} else if err != nil {
				return err
			}

		case "manager":
			var mgr models.Manager
			err = s.tx.Where("user_id = ?", user.ID).First(&mgr).Error
			if err == gorm.ErrRecordNotFound {
				mgr = models.Manager{
					UserID:   user.ID,
					Name:     name,
					Surname:  surname,
					SchoolID: s.school.ID,
				}
				if err := s.tx.Create(&mgr).Error; err != nil {
					return err
				}
			} else if err != nil {
				return err
			}
		}
	}
	return nil
}

/* -------------------------------------------------------- the teachers */

func (s *seeder) seedTeachers() error {
	for _, t := range demoTeachers {
		name, surname := models.ComposeName(t.Given, t.Surname)
		email := s.emailFor(t.Given, t.Surname)

		user, fresh, err := s.ensureUser(email, "teacher", name, surname)
		if err != nil {
			return err
		}
		if fresh {
			s.made("müəllim", 1)
		}

		var teacher models.Teacher
		err = s.tx.Where("user_id = ?", user.ID).First(&teacher).Error
		if err == gorm.ErrRecordNotFound {
			teacher = models.Teacher{
				UserID:   user.ID,
				Name:     name,
				Surname:  surname,
				BranchID: s.branch.ID,
				SchoolID: s.school.ID,
				Subject:  t.Subject,
			}
			if err := s.tx.Create(&teacher).Error; err != nil {
				return err
			}
		} else if err != nil {
			return err
		}
		s.teachers = append(s.teachers, teacher)

		// Which classes they take. The join table has no model of its own, so
		// this is the one place raw SQL is the honest way to write it.
		for _, c := range s.classrooms {
			if !containsInt(t.Grades, c.Grade) {
				continue
			}
			res := s.tx.Exec(
				"INSERT INTO classroom_teachers (classroom_id, teacher_user_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
				c.ID, teacher.UserID)
			if res.Error != nil {
				return res.Error
			}
			if res.RowsAffected > 0 {
				s.made("müəllim–sinif bağlantısı", 1)
			}
		}
	}
	return nil
}

/* -------------------------------------------------------- the students */

func (s *seeder) seedStudents() error {
	if s.opt.perClass == 0 {
		return nil
	}

	for _, p := range s.roster() {
		user, fresh, err := s.ensureUser(p.email, "student", "", "")
		if err != nil {
			return err
		}
		if fresh {
			s.made("şagird", 1)
		}

		var st models.Student
		err = s.tx.Where("user_id = ?", user.ID).First(&st).Error
		if err == gorm.ErrRecordNotFound {
			id := p.classroom.ID
			st = models.Student{
				UserID:      user.ID,
				Name:        p.name,
				Surname:     p.surname,
				BranchID:    s.branch.ID,
				Grade:       p.classroom.Grade,
				ClassGroup:  p.classroom.Letter,
				ClassroomID: &id,
				Status:      models.StudentActive,
				// Roughly the right age for the grade: a 5th-class child is
				// about 11. The day is spread so the birthday list is not
				// everybody at once.
				BirthDate: time.Date(
					time.Now().Year()-(p.classroom.Grade+6),
					time.Month(1+p.n%12), 1+p.n%28, 0, 0, 0, 0, time.UTC),
			}
			if err := s.tx.Create(&st).Error; err != nil {
				return err
			}
		} else if err != nil {
			return err
		}
		s.students = append(s.students, st)
	}
	return nil
}

type rosterEntry struct {
	n             int
	name, surname string
	email         string
	classroom     models.Classroom
}

// roster is the whole register, worked out before anything is written.
//
// It exists so the e-mail addresses can be decided against the register itself
// rather than against the database. An address picked by asking the database
// for a free one is not the same address on the second run — the first run
// took it — so the seeder would create a second Aysu Əliyeva, and then a
// second review and a second shelf for her. Deciding here means the same
// register produces the same addresses every time, which is what makes the
// whole tool re-runnable.
func (s *seeder) roster() []rosterEntry {
	out := make([]rosterEntry, 0, len(s.classrooms)*s.opt.perClass)
	seen := map[string]int{}
	n := 0

	for _, c := range s.classrooms {
		for i := 0; i < s.opt.perClass; i++ {
			girl := i%2 == 1
			given := boyNames[n%len(boyNames)]
			if girl {
				given = girlNames[n%len(girlNames)]
			}
			name, surname := models.ComposeName(given, surnameFor(n, girl))

			// The class goes in the address. Partly because schools write
			// them that way, but mainly because it keeps pupils and staff in
			// separate address spaces: a teacher is ad.soyad@ and a pupil is
			// ad.soyad.7a@, so a child who happens to share a name with a
			// teacher cannot land on the teacher's account and have a pupil
			// profile attached to it.
			local := fmt.Sprintf("%s.%s.%d%s",
				asciiFold(given), asciiFold(surname), c.Grade, asciiFold(c.Letter))

			// Two children of the same name in one class is still possible.
			// The second one gets a 2, the way a school itself would write it.
			seen[local]++
			if seen[local] > 1 {
				local = fmt.Sprintf("%s%d", local, seen[local])
			}

			out = append(out, rosterEntry{
				n:         n,
				name:      name,
				surname:   surname,
				email:     local + "@" + s.opt.domain,
				classroom: c,
			})
			n++
		}
	}
	return out
}

/* ----------------------------------------------------------- the tools */

// ensureUser finds the account with this e-mail or makes it. It never touches
// one that is already there — not the password, not the role, not the name —
// because the accounts a school was handed are not the seeder's to change.
func (s *seeder) ensureUser(email, role, name, surname string) (models.User, bool, error) {
	var u models.User
	err := s.tx.Where("lower(email) = ?", strings.ToLower(email)).First(&u).Error
	if err == nil {
		return u, false, nil
	}
	if err != gorm.ErrRecordNotFound {
		return u, false, err
	}
	u = models.User{Email: email, Password: s.hash, Role: role, Name: name, Surname: surname}
	if err := s.tx.Create(&u).Error; err != nil {
		return u, false, err
	}
	return u, true, nil
}

// emailFor builds an address from a person's name, and nothing else.
//
// It deliberately does NOT look for a free address. An address chosen by
// asking the database which ones are taken changes between runs, and the
// seeder then makes a second copy of everybody — see the comment on roster().
// The names it is given are distinct by construction, so the address is too.
func (s *seeder) emailFor(given, surname string) string {
	local := asciiFold(given)
	if surname != "" {
		local += "." + asciiFold(surname)
	}
	return local + "@" + s.opt.domain
}

// surnameFor picks a surname and puts it in the right form. Azerbaijani
// surnames are gendered by a final "a" — Məmmədov and Məmmədova are the same
// family — and a register where every girl carries the masculine form is the
// first thing an Azerbaijani speaker notices.
func surnameFor(i int, girl bool) string {
	stem := surnameStems[(i*7)%len(surnameStems)]
	if girl {
		return stem + "a"
	}
	return stem
}

// asciiFold turns a name into something that can be the local part of an
// e-mail address. The Azerbaijani alphabet has eight letters ASCII does not,
// and an address with "ə" in it is refused by half the mail software in the
// world.
func asciiFold(s string) string {
	var b strings.Builder
	for _, r := range strings.ToLower(s) {
		switch r {
		case 'ə':
			b.WriteByte('e')
		case 'ğ':
			b.WriteByte('g')
		case 'ı':
			b.WriteByte('i')
		case 'ö':
			b.WriteByte('o')
		case 'ş':
			b.WriteByte('s')
		case 'ü':
			b.WriteByte('u')
		case 'ç':
			b.WriteByte('c')
		case 'ñ':
			b.WriteByte('n')
		default:
			if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
				b.WriteRune(r)
			}
			// Everything else — spaces, apostrophes, the dotted İ once
			// lower-cased — is dropped.
		}
	}
	if b.Len() == 0 {
		return "oxucu"
	}
	return b.String()
}

// subjectKey matches handlers/derslik.go's normalisation closely enough to
// find a subject the school already has: case folded, spaces collapsed.
func subjectKey(name string) string {
	return strings.Join(strings.Fields(strings.ToLower(name)), " ")
}

// startYear is the calendar year the current school year began in. Before
// September that is last year — run in June, "2026/2027" is still the year in
// progress, not the one about to start.
func startYear(now time.Time) int {
	if now.Month() < time.September {
		return now.Year() - 1
	}
	return now.Year()
}

func academicYearLabel(now time.Time) string {
	y := startYear(now)
	return fmt.Sprintf("%d/%d", y, y+1)
}

func containsInt(xs []int, x int) bool {
	for _, v := range xs {
		if v == x {
			return true
		}
	}
	return false
}

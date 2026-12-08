// Command seeddemo fills a school out into something worth showing: a dərs
// ili, the curriculum, classrooms with children in them, teachers who take
// those classes, a catalogue with copies on the shelf, and enough circulation
// behind it that the analytics screens have shapes on them rather than zeros.
//
// It GROWS a school that already exists rather than creating one. A freshly
// deployed instance has the accounts somebody made by hand with createadmin
// and nothing else; this is what turns that into a demo. Which school is
// chosen by -school, matched on the name.
//
// Everything it creates is matched before it is made — a classroom by grade and
// letter, a person by e-mail, a book by the catalogue resolver the book form
// itself uses — so running it twice does not double the school. That matters
// more than it sounds: the run before a presentation is never the first one.
//
// IT IS A DRY RUN UNLESS YOU PASS -apply. The dry run is not a second code
// path that can drift out of step with the real one: the same work happens
// inside a transaction that is then rolled back, so what it reports is what
// would actually have been written.
//
// Usage:
//
//	go run ./cmd/seeddemo                          # report, change nothing
//	go run ./cmd/seeddemo -apply
//	go run ./cmd/seeddemo -books ../tools/demo-books.json -apply
//	go run ./cmd/seeddemo -school "Hədəf" -students 20 -apply
//
// On the deployment, through the container:
//
//	docker compose exec app ./seeddemo
//	docker compose exec app ./seeddemo -apply
//
// The books come from a JSON file, not from this binary, because the catalogue
// is the one part of a demo that is specific to the school being shown. See
// tools/xlsx_to_books.py, which converts a librarian's spreadsheet into that
// file.
package main

import (
	"errors"
	"flag"
	"fmt"
	stdlog "log"
	"os"
	"sort"
	"strings"
	"time"
	"unicode/utf8"

	"golang.org/x/crypto/bcrypt"
	"gorm.io/gorm"
	"gorm.io/gorm/logger"

	"school-library-system/database"
	"school-library-system/models"
)

// errDryRun rolls the transaction back at the end of a run without -apply. It
// is never reported as a failure.
var errDryRun = errors.New("dry run")

type options struct {
	school   string
	branchID uint
	booksSrc string
	perClass int
	password string
	domain   string
	apply    bool
}

// seeder carries the one transaction everything runs in, the resolved school
// and branch, and the tally that gets printed at the end.
type seeder struct {
	tx   *gorm.DB
	opt  options
	hash []byte // the demo password, hashed once and shared

	school models.School
	branch models.Branch

	year       models.AcademicYear
	subjects   map[string]*models.Subject
	conditions []models.CopyCondition
	classrooms []models.Classroom
	teachers   []models.Teacher
	students   []models.Student
	books      []models.Book
	copies     []models.BookCopy

	statuses struct {
		copyAvailable, copyLoaned, copyReserved uint
		loanActive, loanReturned                uint
		resPending, resApproved, resCompleted   uint
	}

	counts map[string]int
	order  []string
}

// made records one thing created, for the report. Called with 0 it still
// registers the line, so a stage that found everything already in place says
// so instead of vanishing.
func (s *seeder) made(what string, n int) {
	if _, seen := s.counts[what]; !seen {
		s.order = append(s.order, what)
	}
	s.counts[what] += n
}

func main() {
	var opt options
	flag.StringVar(&opt.school, "school", "Hədəf", "which school to grow, matched on its name")
	flag.UintVar(&opt.branchID, "branch", 0, "branch id; 0 picks the school's lowest-numbered branch")
	flag.StringVar(&opt.booksSrc, "books", "", "path to a books JSON file; empty skips the catalogue")
	flag.IntVar(&opt.perClass, "students", 18, "students per classroom")
	flag.StringVar(&opt.password, "password", "Demo2026!", "password for every account this creates")
	flag.StringVar(&opt.domain, "domain", "hedef.edu.az", "e-mail domain for the accounts it creates")
	flag.BoolVar(&opt.apply, "apply", false, "actually write; without it nothing is kept")
	flag.Parse()

	if opt.perClass < 0 || opt.perClass > 40 {
		fmt.Fprintln(os.Stderr, "-students must be between 0 and 40")
		os.Exit(2)
	}
	if len(opt.password) < 8 {
		fmt.Fprintln(os.Stderr, "-password must be at least 8 characters, like the ones the app itself requires")
		os.Exit(2)
	}

	database.Connect()

	// Finding nothing is the normal case in a seeder: every stage asks whether
	// a thing exists before making it, and GORM logs each of those misses at
	// error level. Several hundred red "record not found" lines above the
	// report is indistinguishable from a tool that failed, which is not what
	// anybody wants to read five minutes before a presentation.
	database.DB.Logger = logger.New(
		stdlog.New(os.Stderr, "", stdlog.LstdFlags),
		logger.Config{
			SlowThreshold:             500 * time.Millisecond,
			LogLevel:                  logger.Warn,
			IgnoreRecordNotFoundError: true,
		},
	)

	// One hash for every account. They all share this password by design — it
	// is printed on a slide — so hashing it 200 times would only cost three
	// minutes of bcrypt for an identical result.
	hash, err := bcrypt.GenerateFromPassword([]byte(opt.password), 14)
	if err != nil {
		fmt.Fprintln(os.Stderr, "could not hash the password:", err)
		os.Exit(1)
	}

	s := &seeder{opt: opt, hash: hash, counts: map[string]int{}, subjects: map[string]*models.Subject{}}

	err = database.DB.Transaction(func(tx *gorm.DB) error {
		s.tx = tx

		if err := s.resolveTarget(); err != nil {
			return err
		}
		fmt.Printf("school %d %q · branch %d %q\n\n", s.school.ID, s.school.Name, s.branch.ID, s.branch.Name)

		for _, stage := range []struct {
			label string
			run   func() error
		}{
			{"the calendar and the curriculum", s.seedCalendar},
			{"the shelf's own lists", s.seedBranchLists},
			{"classrooms", s.seedClassrooms},
			{"the staff the desk is run from", s.seedStaff},
			{"teachers", s.seedTeachers},
			{"students", s.seedStudents},
			{"the catalogue", s.seedCatalogue},
			{"circulation", s.seedCirculation},
			{"reviews and diaries", s.seedSocial},
			{"projects and the reading campaign", s.seedProjects},
			{"the dərslik system", s.seedDerslik},
		} {
			if err := stage.run(); err != nil {
				return fmt.Errorf("%s: %w", stage.label, err)
			}
		}

		if !opt.apply {
			return errDryRun
		}
		return nil
	})

	if err != nil && !errors.Is(err, errDryRun) {
		fmt.Fprintln(os.Stderr, "\nnothing was written:", err)
		os.Exit(1)
	}

	s.report()
}

// resolveTarget finds the school named on the command line and the branch to
// stock. It refuses rather than guesses when the name matches more than one
// school, because the wrong answer here puts a demo inside a real school.
func (s *seeder) resolveTarget() error {
	var schools []models.School
	if err := s.tx.Where("name ILIKE ?", "%"+s.opt.school+"%").Order("id").Find(&schools).Error; err != nil {
		return err
	}
	switch len(schools) {
	case 0:
		var all []models.School
		s.tx.Order("id").Find(&all)
		names := make([]string, 0, len(all))
		for _, sc := range all {
			names = append(names, fmt.Sprintf("%d %q", sc.ID, sc.Name))
		}
		return fmt.Errorf("no school matches %q. There are: %s", s.opt.school, strings.Join(names, ", "))
	case 1:
	default:
		names := make([]string, 0, len(schools))
		for _, sc := range schools {
			names = append(names, fmt.Sprintf("%d %q", sc.ID, sc.Name))
		}
		return fmt.Errorf("%q matches %d schools (%s) — name one of them exactly",
			s.opt.school, len(schools), strings.Join(names, ", "))
	}
	s.school = schools[0]

	q := s.tx.Where("school_id = ?", s.school.ID)
	if s.opt.branchID != 0 {
		q = q.Where("id = ?", s.opt.branchID)
	}
	if err := q.Order("id").First(&s.branch).Error; err != nil {
		if errors.Is(err, gorm.ErrRecordNotFound) {
			return fmt.Errorf("school %d %q has no branch%s — create one first, on Məktəb ayarları → Filiallar",
				s.school.ID, s.school.Name,
				map[bool]string{true: "", false: fmt.Sprintf(" with id %d", s.opt.branchID)}[s.opt.branchID == 0])
		}
		return err
	}
	return nil
}

func (s *seeder) report() {
	fmt.Println()
	if len(s.order) == 0 {
		fmt.Println("nothing to do — the school already has everything this seeder makes.")
		return
	}

	// Every label here is Azerbaijani, and %-*s pads to a count of bytes:
	// "kitabxanaçı" is eleven characters and thirteen bytes, so a width taken
	// from len() indents the pure-ASCII rows two spaces too far.
	width := 0
	for _, k := range s.order {
		if n := utf8.RuneCountInString(k); n > width {
			width = n
		}
	}
	lines := make([]string, 0, len(s.order))
	for _, k := range s.order {
		pad := strings.Repeat(" ", width-utf8.RuneCountInString(k))
		lines = append(lines, fmt.Sprintf("  %s%s  %d", k, pad, s.counts[k]))
	}
	sort.Strings(lines)
	fmt.Println(strings.Join(lines, "\n"))

	fmt.Println()
	if s.opt.apply {
		fmt.Printf("Written. Every account this created signs in with: %s\n", s.opt.password)
		fmt.Println("Change it before the school uses this for real — cmd/resetpassword does one account.")
	} else {
		fmt.Println("DRY RUN — the transaction was rolled back and nothing above was kept.")
		fmt.Println("Run it again with -apply to write it.")
	}
}

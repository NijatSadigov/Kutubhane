package main

import (
	"time"

	"school-library-system/models"
)

// How much circulation to make, as a share of what there is to work with.
// These are the numbers that decide whether the analytics screens look like a
// school or like a test fixture.
const (
	// Of the copies on the shelf, how many are out with a reader right now.
	// Too few and the desk screen is empty; too many and the catalogue shows
	// nothing available to borrow, which is worse because it is the first
	// screen a visitor touches.
	activeShareNum, activeShareDen = 2, 5

	// Of those active loans, how many are past their due date. A fifth is
	// about what a real school runs at, and it is enough to put something in
	// every one of the three overdue colour bands.
	overdueShareNum, overdueShareDen = 1, 5
)

// seedCirculation lends books out. It works from what the branch holds, not
// from what this run added, and it tops up rather than duplicating: a second
// run finds the loans already there and makes none.
func (s *seeder) seedCirculation() error {
	if len(s.students) == 0 || len(s.copies) == 0 {
		return nil
	}

	// Copies free to lend. One active loan needs a copy of its own; a returned
	// loan does not, because the copy came back.
	free := make([]models.BookCopy, 0, len(s.copies))
	for _, c := range s.copies {
		var out int64
		s.tx.Model(&models.Loan{}).
			Where("book_copy_id = ? AND return_date IS NULL", c.ID).Count(&out)
		if out == 0 {
			free = append(free, c)
		}
	}

	// The reservation queue below takes its copies from the far end of the
	// free list so an approved hold and an active loan never fight over the
	// same copy. That only holds while the loans come off the front, so the
	// tail it will want is set aside here and the loans stride across the
	// rest.
	// Sized from the loan count the shelf could support rather than the one
	// it ends up with, since that is the larger of the two and this has to be
	// decided before the cap below is known.
	lendable := free
	if holdBack := reservationTarget(len(s.copies) * activeShareNum / activeShareDen); len(lendable) > holdBack {
		lendable = lendable[:len(lendable)-holdBack]
	}

	wantActive := len(s.copies) * activeShareNum / activeShareDen
	if wantActive > len(lendable) {
		wantActive = len(lendable)
	}
	if wantActive > len(s.students) {
		// Nobody holds two books in this demo. Readers who borrow more than
		// one at a time are interesting, but a reader at their borrow limit
		// looks like a bug on the desk screen.
		wantActive = len(s.students)
	}

	var haveActive int64
	s.tx.Model(&models.Loan{}).
		Joins("JOIN book_copies ON book_copies.id = loans.book_copy_id").
		Joins("JOIN books ON books.id = book_copies.book_id").
		Where("books.branch_id = ? AND loans.return_date IS NULL", s.branch.ID).
		Count(&haveActive)

	now := time.Now()
	made := 0
	for i := int(haveActive); i < wantActive; i++ {
		// Which copy. Strided, for the same reason the reader is: walking the
		// shelf in order lends out one unbroken run of it, so the catalogue
		// showed the first forty-five titles with every copy gone and the
		// last ninety-five with nothing out at all — a column headed
		// "mövcudluq" saying the library had been robbed front to back.
		cp := lendable[(i*coprimeStride(len(lendable)))%len(lendable)]

		// One loan each, which is what the cap above is for: wantActive is
		// held down to the size of the register so nobody ends up holding
		// two. A stride rather than plain order so the books that are out are
		// spread over the whole register instead of filling the first six
		// classes and leaving the last four with nobody holding anything.
		//
		// It used to step by five, and five shares a factor with a register
		// of 180 — so the walk reached 36 children and handed those 36 three
		// and four books apiece while the other 144 showed nothing at all.
		// Invisible at seventeen loans; the first thing on the desk screen at
		// a hundred.
		student := s.students[(i*coprimeStride(len(s.students))+1)%len(s.students)]

		// Spread the issue dates back so the desk's "out today" and the loan
		// ages are not all the same — but never further back than the loan
		// period, or the loan comes out overdue by accident instead of by the
		// rule below.
		//
		// This was a spread of three weeks against a fortnight's loan. With
		// seventeen loans it was nearly invisible; with a hundred it put a
		// third of the shelf overdue in a band the design does not colour,
		// and the cohort issued exactly loanDays ago fell due at the moment
		// the seeder ran and went overdue a second later. A catalogue six
		// times bigger is what made it show.
		//
		// The step is 1 rather than a stride: a stride has to be coprime to
		// the spread or it visits a handful of the days over and over, and
		// the spread here is whatever the branch set its loan period to.
		spread := s.loanDays() - 2
		if spread < 1 {
			spread = 1
		}
		issued := now.AddDate(0, 0, -(i % spread))
		due := issued.AddDate(0, 0, s.loanDays())

		// Every fifth loan is overdue, and the amount by which it is overdue
		// cycles through the three bands the design colours differently: a few
		// days, over a week, over a fortnight.
		if i%overdueShareDen < overdueShareNum {
			overdueBy := []int{3, 9, 17}[(i/overdueShareDen)%3]
			due = now.AddDate(0, 0, -overdueBy)
			issued = due.AddDate(0, 0, -s.loanDays())
		}

		active := s.statuses.loanActive
		if err := s.tx.Create(&models.Loan{
			StudentID:  student.UserID,
			BookCopyID: cp.ID,
			IssueDate:  issued,
			DueDate:    due,
			StatusID:   &active,
		}).Error; err != nil {
			return err
		}
		if s.statuses.copyLoaned != 0 {
			if err := s.tx.Model(&models.BookCopy{}).Where("id = ?", cp.ID).
				Update("status_id", s.statuses.copyLoaned).Error; err != nil {
				return err
			}
		}
		made++
	}
	s.made("verilmiş kitab (hazırda oxucuda)", made)

	if err := s.seedReturnedLoans(wantActive); err != nil {
		return err
	}
	if err := s.seedReservations(free, wantActive); err != nil {
		return err
	}
	return s.seedBookRequests()
}

// How many books each reader got through this year, cycled over the register.
//
// It is a spread rather than an average because a library is a spread: a few
// children read constantly, most read a few, and some have not borrowed
// anything. Giving everyone the mean instead would flatten the one thing the
// standings, the top-reader card and the badges all exist to show, and every
// class would tie.
//
// It also decides how much history there is at all — roughly two and a half
// books per child across the register, which for a school this size is a
// year's worth.
//
// The length matters and is not 30. The surname list is 30 long and is walked
// with a stride coprime to it, so an appetite list of 30 would line up with it
// exactly: every heavy reader in the school would turn out to be a Nəbiyev,
// because one appetite index would map to one surname for ever. 23 is prime
// and shares no factor with 30, so the two cycles drift against each other and
// the top of the standings has a mix of families in it, which is the only
// reason anybody would look at this number.
var readingAppetite = []int{0, 1, 2, 1, 3, 2, 0, 4, 1, 2, 6, 1, 3, 2, 1, 9, 2, 0, 5, 1, 2, 7, 3}

// seedReturnedLoans is the history behind the numbers: loans issued and
// returned over the past eight months. A copy can appear many times here,
// because it came back each time.
func (s *seeder) seedReturnedLoans(int) error {
	// The whole year, flattened into one list, so topping up after a partial
	// run means skipping the first few rather than recomputing who read what.
	type past struct{ student, nth int }
	var plan []past
	for i := range s.students {
		for k := 0; k < readingAppetite[i%len(readingAppetite)]; k++ {
			plan = append(plan, past{student: i, nth: k})
		}
	}

	var have int64
	s.tx.Model(&models.Loan{}).
		Joins("JOIN book_copies ON book_copies.id = loans.book_copy_id").
		Joins("JOIN books ON books.id = book_copies.book_id").
		Where("books.branch_id = ? AND loans.return_date IS NOT NULL", s.branch.ID).
		Count(&have)

	now := time.Now()
	made := 0
	for i := int(have); i < len(plan); i++ {
		p := plan[i]
		student := s.students[p.student]

		// A reader's books are spread across their own year rather than all
		// in one week, and different readers are spread differently, so the
		// monthly chart has a line with movement in it rather than one bar.
		cp := s.copies[(p.student*7+p.nth*13)%len(s.copies)]
		daysAgo := 9 + (p.nth*47+p.student*11)%250
		issued := now.AddDate(0, 0, -daysAgo)
		due := issued.AddDate(0, 0, s.loanDays())

		// Most readers bring a book back before it is due; some do not. The
		// early-return badge needs both to exist.
		returned := due.AddDate(0, 0, -[]int{1, 3, 6, 0, -2, 2, 9, -5}[i%8])
		if returned.Before(issued) {
			returned = issued.AddDate(0, 0, 2)
		}

		returnedStatus := s.statuses.loanReturned
		if returnedStatus == 0 {
			returnedStatus = s.statuses.loanActive
		}
		loan := models.Loan{
			StudentID:  student.UserID,
			BookCopyID: cp.ID,
			IssueDate:  issued,
			DueDate:    due,
			ReturnDate: &returned,
			StatusID:   &returnedStatus,
		}
		if err := s.tx.Create(&loan).Error; err != nil {
			return err
		}

		// A finished book that left no trace is a book the reader is not
		// credited with: the pages-read totals, the reading speed, the genre
		// mix on their shelf and every badge above the first are all computed
		// from the diary, not from the loan. So each one ends with the reader
		// on its last page.
		if err := s.finishDiary(loan); err != nil {
			return err
		}
		made++
	}
	s.made("qaytarılmış kitab (tarixçə)", made)
	return nil
}

// finishDiary writes the entries behind a book somebody read to the end: one
// shortly after they took it out, then the last stretch on consecutive days
// ending the day it came back.
//
// The consecutive run at the end is not decoration. A reading streak counts
// days in a row with an entry in the diary, and entries spaced evenly across a
// fortnight's loan never land on two days running — so every reader in the
// school showed a streak of zero and a best of one, on a card whose whole
// purpose is to show a number going up. Finishing a book over its last few
// evenings is also simply what people do.
func (s *seeder) finishDiary(loan models.Loan) error {
	pages := s.pagesOfLoan(loan)
	span := int(loan.ReturnDate.Sub(loan.IssueDate).Hours() / 24)
	if span < 3 {
		span = 3
	}

	const entries = 4 // one early, then a three-day run to the end
	for k := 1; k <= entries; k++ {
		page := pages * k / entries

		// The first entry sits early in the loan; the rest count back from
		// the return date, a day apart.
		when := loan.IssueDate.AddDate(0, 0, 1)
		if k > 1 {
			when = loan.ReturnDate.AddDate(0, 0, -(entries - k))
		}
		// Never before the book was borrowed, however short the loan was.
		if when.Before(loan.IssueDate) {
			when = loan.IssueDate.AddDate(0, 0, k-1)
		}
		loanID := loan.ID
		if err := s.tx.Create(&models.ReadingLog{
			LoanID:    &loanID,
			EditionID: s.editionOfLoan(loan),
			StudentID: loan.StudentID,
			Page:      page,
			Note:      diaryNotes[(int(loan.ID)*3+k)%len(diaryNotes)],
			CreatedAt: when,
		}).Error; err != nil {
			return err
		}
		s.made("oxu gündəliyi qeydi", 1)
	}
	return nil
}

// seedReservations fills the "Rezerv edilən kitablar" queue: some waiting for
// the library to look at them, some approved and waiting on the shelf for the
// reader to come in.
func (s *seeder) seedReservations(free []models.BookCopy, activeCount int) error {
	if s.statuses.resPending == 0 || len(free) == 0 {
		return nil
	}

	var have int64
	s.tx.Model(&models.Reservation{}).
		Joins("JOIN book_copies ON book_copies.id = reservations.book_copy_id").
		Joins("JOIN books ON books.id = book_copies.book_id").
		Where("books.branch_id = ?", s.branch.ID).
		Count(&have)

	// A queue roughly a sixth the size of the loan desk. Enough to look like a
	// working library, not so much that it reads as a backlog.
	want := reservationTarget(activeCount)

	now := time.Now()
	made := 0
	for i := int(have); i < want; i++ {
		// Reserve from the far end of the free list so an approved reservation
		// and an active loan do not fight over the same copy.
		cp := free[len(free)-1-(i%len(free))]
		student := s.students[(i*13+5)%len(s.students)]

		requested := now.AddDate(0, 0, -(1 + i%9))
		res := models.Reservation{
			StudentID:   student.UserID,
			BookCopyID:  cp.ID,
			RequestDate: requested,
			PickupDays:  s.branch.MaxPickupDays,
			LoanDays:    s.loanDays(),
			StatusID:    &s.statuses.resPending,
		}

		// Every other one has been approved and is on the hold shelf with a
		// deadline to collect by.
		if i%2 == 1 && s.statuses.resApproved != 0 {
			deadline := requested.AddDate(0, 0, s.branch.MaxPickupDays)
			res.StatusID = &s.statuses.resApproved
			res.PickupDeadline = &deadline
			if s.statuses.copyReserved != 0 {
				if err := s.tx.Model(&models.BookCopy{}).Where("id = ?", cp.ID).
					Update("status_id", s.statuses.copyReserved).Error; err != nil {
					return err
				}
			}
		}

		if err := s.tx.Create(&res).Error; err != nil {
			return err
		}
		made++
	}
	s.made("rezerv", made)
	return nil
}

// seedBookRequests is the other queue: a reader asking for a book the library
// does not have at all.
func (s *seeder) seedBookRequests() error {
	made := 0
	for i, w := range wantedBooks {
		if len(s.students) == 0 {
			break
		}
		student := s.students[(i*29+11)%len(s.students)]

		var n int64
		s.tx.Model(&models.BookRequest{}).
			Where("branch_id = ? AND title = ?", s.branch.ID, w.Title).Count(&n)
		if n > 0 {
			continue
		}

		status := "PENDING"
		if i == len(wantedBooks)-1 {
			status = "FULFILLED"
		}
		if err := s.tx.Create(&models.BookRequest{
			StudentID: student.UserID,
			BranchID:  s.branch.ID,
			Title:     w.Title,
			Author:    w.Author,
			Note:      w.Note,
			Status:    status,
			CreatedAt: time.Now().AddDate(0, 0, -(3 + i*6)),
		}).Error; err != nil {
			return err
		}
		made++
	}
	s.made("kitab sorğusu", made)
	return nil
}

// loanDays is how long this branch lends a book for, with a fallback for a
// branch whose settings were never filled in.
// reservationTarget is how many holds the queue should be carrying for a given
// number of loans out. Both halves of the circulation stage need the same
// answer: the reservations are taken from the tail of the free list, and the
// loans have to leave exactly that much of it alone.
func reservationTarget(activeCount int) int {
	if n := activeCount / 6; n > 4 {
		return n
	}
	return 4
}

// coprimeStride picks a step that walks a list of n entries without repeating
// one until it has visited them all. A step sharing a factor with n visits
// only n/gcd of them and then goes round again, which is the trap this file
// has now fallen into twice: a step of five over a register of 180 put every
// book in the school in the hands of a fifth of the children, and an appetite
// list 30 long against 30 surnames made every heavy reader a Nəbiyev.
//
// The register's size is -students times the number of classes, so it is not
// known here and the step cannot be a constant chosen once by hand.
func coprimeStride(n int) int {
	for _, step := range []int{7, 11, 13, 17, 19, 23, 29, 31} {
		if n > step && gcd(step, n) == 1 {
			return step
		}
	}
	return 1
}

func gcd(a, b int) int {
	for b != 0 {
		a, b = b, a%b
	}
	return a
}

func (s *seeder) loanDays() int {
	if s.branch.DefaultLoanDays > 0 {
		return s.branch.DefaultLoanDays
	}
	return 14
}

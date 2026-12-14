package main

import (
	"time"

	"gorm.io/gorm"

	"school-library-system/models"
)

// seedSocial writes the reader side of the demo: reviews with ratings, the
// replies under them, the helpful votes that order them, private shelves, a
// reading goal, and the diary entries behind a loan in progress.
//
// Reviews attach to the Work, not to the holding, and there is a unique index
// on (user, work). That makes this stage idempotent for free: a second run
// finds the review already there and moves on.
func (s *seeder) seedSocial() error {
	if len(s.students) == 0 {
		return nil
	}

	works := s.branchWorkIDs()
	if len(works) == 0 {
		return nil
	}

	if err := s.seedReviews(works); err != nil {
		return err
	}
	if err := s.seedShelves(works); err != nil {
		return err
	}
	return s.seedDiaries()
}

// branchWorkIDs is every work the branch holds a copy of, in a stable order.
func (s *seeder) branchWorkIDs() []uint {
	var ids []uint
	s.tx.Model(&models.Book{}).
		Joins("JOIN editions ON editions.id = books.edition_id").
		Where("books.branch_id = ?", s.branch.ID).
		Distinct().
		Order("editions.work_id").
		Pluck("editions.work_id", &ids)
	return ids
}

// About how many of the branch's works carry a review. Not all of them: a
// catalogue where every single book has been reviewed is the detail that makes
// a demo look generated.
const reviewedShareNum, reviewedShareDen = 3, 4

func (s *seeder) seedReviews(works []uint) error {
	now := time.Now()
	reviews := 0
	replies := 0
	votes := 0

	// Two or three reviews on the popular works, one on most, none on the
	// rest. The reader app sorts by helpful votes, so a book wants more than
	// one review before that ordering means anything.
	n := 0
	for wi, workID := range works {
		if wi*reviewedShareDen/len(works) >= reviewedShareNum {
			break
		}
		perWork := 1 + (wi % 3)

		for k := 0; k < perWork; k++ {
			student := s.students[(n*17+wi)%len(s.students)]
			text := reviewTexts[n%len(reviewTexts)]

			var existing models.Review
			err := s.tx.Where("work_id = ? AND user_id = ?", workID, student.UserID).First(&existing).Error
			if err == nil {
				n++
				continue
			}
			if err != gorm.ErrRecordNotFound {
				return err
			}

			r := models.Review{
				WorkID:    workID,
				UserID:    student.UserID,
				Rating:    text.Rating,
				Text:      text.Text,
				CreatedAt: now.AddDate(0, 0, -(4 + (n*13)%180)),
			}
			// One review in the whole demo is hidden by a moderator, so the
			// Şikayətlər screen has something that was acted on.
			if n == 7 {
				r.Spoiler = true
			}
			if err := s.tx.Create(&r).Error; err != nil {
				return err
			}
			reviews++

			// Helpful votes, more on the higher-rated reviews, from readers
			// other than the author.
			for v := 0; v < n%4; v++ {
				voter := s.students[(n*23+v*7+1)%len(s.students)]
				if voter.UserID == student.UserID {
					continue
				}
				res := s.tx.Exec(
					"INSERT INTO review_votes (review_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
					r.ID, voter.UserID, now)
				if res.Error != nil {
					return res.Error
				}
				votes += int(res.RowsAffected)
			}

			// A reply under every third review. The last text in the pool is
			// the library's, and a staff reply is what the design's Moderator
			// badge is for — so it comes from a librarian when there is one.
			if n%3 == 0 {
				text := reviewReplies[n%len(reviewReplies)]
				author := s.students[(n*31+3)%len(s.students)].UserID
				if text == reviewReplies[len(reviewReplies)-1] {
					if id := s.aLibrarian(); id != 0 {
						author = id
					}
				}
				if err := s.tx.Create(&models.ReviewReply{
					ReviewID:  r.ID,
					UserID:    author,
					Text:      text,
					CreatedAt: r.CreatedAt.AddDate(0, 0, 1),
				}).Error; err != nil {
					return err
				}
				replies++
			}
			n++
		}
	}

	s.made("rəy", reviews)
	s.made("rəyə cavab", replies)
	s.made("faydalı səsi", votes)
	return nil
}

// aLibrarian is any librarian of this branch, for the staff reply. Zero when
// the branch has none, in which case the reply comes from a reader instead.
func (s *seeder) aLibrarian() uint {
	var id uint
	s.tx.Model(&models.Librarian{}).Where("branch_id = ?", s.branch.ID).
		Order("user_id").Limit(1).Pluck("user_id", &id)
	return id
}

// seedShelves gives readers a "Mənim rəfim" with something on it: books they
// want to read, are reading, and have finished, and a yearly goal to measure
// against.
func (s *seeder) seedShelves(works []uint) error {
	statuses := []string{"WANT", "READING", "READ"}
	items := 0
	goals := 0

	for i, st := range s.students {
		// Every reader gets a few; the first third of the register gets more,
		// so the standings have a top.
		howMany := 2 + i%4
		if i < len(s.students)/3 {
			howMany += 3
		}

		for k := 0; k < howMany && k < len(works); k++ {
			workID := works[(i*5+k*3)%len(works)]
			res := s.tx.Exec(`INSERT INTO shelf_items (user_id, work_id, status, favorite, created_at, updated_at)
			                  VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
				st.UserID, workID, statuses[(i+k)%len(statuses)], k == 0 && i%3 == 0,
				time.Now().AddDate(0, 0, -(5+(i*7+k)%200)), time.Now())
			if res.Error != nil {
				return res.Error
			}
			items += int(res.RowsAffected)
		}

		// Two readers in three have set themselves a goal for the year.
		if i%3 != 2 {
			res := s.tx.Exec(`INSERT INTO reading_goals (user_id, year, target, created_at, updated_at)
			                  VALUES (?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`,
				st.UserID, time.Now().Year(), 6+(i%4)*3, time.Now(), time.Now())
			if res.Error != nil {
				return res.Error
			}
			goals += int(res.RowsAffected)
		}
	}

	s.made("rəf qeydi", items)
	s.made("illik oxu hədəfi", goals)
	return nil
}

// seedDiaries puts progress behind the loans that are still out. Without it
// every reader on the desk screen is on page zero, and the pages-read numbers
// the badges and the standings are computed from are all nil.
func (s *seeder) seedDiaries() error {
	var loans []models.Loan
	if err := s.tx.
		Joins("JOIN book_copies ON book_copies.id = loans.book_copy_id").
		Joins("JOIN books ON books.id = book_copies.book_id").
		Where("books.branch_id = ? AND loans.return_date IS NULL", s.branch.ID).
		Order("loans.id").
		Find(&loans).Error; err != nil {
		return err
	}

	made := 0
	for i, loan := range loans {
		var have int64
		s.tx.Model(&models.ReadingLog{}).Where("loan_id = ?", loan.ID).Count(&have)
		if have > 0 {
			continue
		}

		// How far through the book they are, and how many sittings it took.
		pages := s.pagesOfLoan(loan)
		entries := 3 + i%3
		reached := pages * (30 + (i*17)%60) / 100
		if reached < 10 {
			reached = 10 + i%40
		}

		// Every third reader has read on each of the last few days, so the
		// streak counter on their shelf is not a row of zeros. The rest are
		// spaced out, because a demo where every single child has a running
		// streak is a demo nobody believes.
		streaking := i%3 == 0
		for k := 0; k < entries; k++ {
			page := reached * (k + 1) / entries

			var when time.Time
			if streaking {
				// Counting back from today, one entry a day.
				when = midnight(time.Now()).AddDate(0, 0, -(entries - 1 - k))
			} else {
				when = loan.IssueDate.AddDate(0, 0, 1+k*3)
			}
			// A diary entry before the book was borrowed reads as a bug.
			if when.Before(loan.IssueDate) {
				when = loan.IssueDate.AddDate(0, 0, k)
			}

			loanID := loan.ID
			if err := s.tx.Create(&models.ReadingLog{
				LoanID:    &loanID,
				EditionID: s.editionOfLoan(loan),
				StudentID: loan.StudentID,
				Page:      page,
				Note:      diaryNotes[(i*3+k)%len(diaryNotes)],
				CreatedAt: when,
			}).Error; err != nil {
				return err
			}
			made++
		}
	}
	s.made("oxu gündəliyi qeydi", made)
	return nil
}

// pagesOfLoan is how long the borrowed book is, so a diary entry's page number
// is inside it. Falls back to a plausible length for a catalogue row that
// never recorded one.
func (s *seeder) pagesOfLoan(loan models.Loan) int {
	var pages int
	s.tx.Table("loans").
		Joins("JOIN book_copies ON book_copies.id = loans.book_copy_id").
		Joins("JOIN books ON books.id = book_copies.book_id").
		Where("loans.id = ?", loan.ID).
		Limit(1).
		Pluck("books.page_count", &pages)
	if pages <= 0 {
		return 220
	}
	return pages
}

// editionOfLoan is the catalogue edition behind a loan's copy, or nil where the
// holding has none. A diary entry carries it, as the app's own entries do.
func (s *seeder) editionOfLoan(loan models.Loan) *uint {
	var ids []uint
	s.tx.Table("loans").
		Joins("JOIN book_copies ON book_copies.id = loans.book_copy_id").
		Joins("JOIN books ON books.id = book_copies.book_id").
		Where("loans.id = ? AND books.edition_id IS NOT NULL", loan.ID).
		Limit(1).
		Pluck("books.edition_id", &ids)
	if len(ids) == 0 {
		return nil
	}
	return &ids[0]
}

// midnight is the start of a day, so a diary entry counts towards that day's
// streak however late the seeder happened to run.
func midnight(t time.Time) time.Time {
	y, m, d := t.Date()
	return time.Date(y, m, d, 9, 0, 0, 0, t.Location())
}

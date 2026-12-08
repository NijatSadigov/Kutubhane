package main

import (
	"time"

	"gorm.io/gorm"

	"school-library-system/models"
)

// seedProjects fills Layihələr, and through it Müsabiqələr.
//
// A project with a reading list does not grow its own copy of books and
// sign-ups — it creates the Challenge behind it and stays the staff's planning
// view of the same thing. See the comment on Project.ChallengeID. So this one
// stage is what puts something on both screens.
//
// It does NOT write quiz questions. A quiz asks about a particular book, and
// the catalogue here comes from whatever spreadsheet the school imported — so
// anything this could generate would be a plausible-looking question with a
// made-up answer about a real novel. An empty quiz is honest and is a good
// thing to build live in front of an audience; a wrong one is not.
func (s *seeder) seedProjects() error {
	if len(s.classrooms) == 0 || len(s.students) == 0 {
		return nil
	}

	author := s.aLibrarian()
	if author == 0 {
		author = s.anAdmin()
	}
	now := time.Now()

	for _, p := range demoProjects {
		var existing models.Project
		err := s.tx.Where("school_id = ? AND title = ?", s.school.ID, p.Title).First(&existing).Error
		if err == nil {
			continue
		}
		if err != gorm.ErrRecordNotFound {
			return err
		}

		// Where it sits in the year. A finished project is behind us, the
		// active one is halfway through, and the planned one has not begun.
		var startsOn, endsOn time.Time
		switch p.Status {
		case models.ProjectDone:
			startsOn, endsOn = now.AddDate(0, -3, 0), now.AddDate(0, -2, -10)
		case models.ProjectActive:
			startsOn, endsOn = now.AddDate(0, 0, -24), now.AddDate(0, 1, 6)
		default:
			startsOn, endsOn = now.AddDate(0, 1, 20), now.AddDate(0, 2, 0)
		}

		branchID := s.branch.ID
		project := models.Project{
			SchoolID:    s.school.ID,
			BranchID:    &branchID,
			Audience:    models.AudienceSchool,
			Kind:        p.Kind,
			Title:       p.Title,
			Description: p.Description,
			Status:      p.Status,
			StartsOn:    &startsOn,
			EndsOn:      &endsOn,
			GoalTarget:  p.GoalTarget,
			GoalUnit:    p.GoalUnit,
			CreatedBy:   author,
			CreatedAt:   startsOn.AddDate(0, 0, -7),
		}

		// A reading list means a challenge behind it, which is what readers
		// actually see and join.
		audience := s.classrooms
		if p.Classes && len(s.classrooms) > 3 {
			audience = s.classrooms[:3]
		}
		if p.Classes {
			project.Audience = models.AudienceClasses
		}

		if p.Reading {
			ch, err := s.challengeFor(p.Title, p.Description, startsOn, endsOn, author)
			if err != nil {
				return err
			}
			if ch != nil {
				project.ChallengeID = &ch.ID
			}
		}

		if err := s.tx.Create(&project).Error; err != nil {
			return err
		}
		s.made("layihə", 1)

		if p.Classes {
			for _, c := range audience {
				res := s.tx.Exec(
					"INSERT INTO project_classrooms (project_id, classroom_id) VALUES (?, ?) ON CONFLICT DO NOTHING",
					project.ID, c.ID)
				if res.Error != nil {
					return res.Error
				}
			}
		}

		// The log a finished project is measured by. Progress is derived from
		// these, never stored, so a project with a goal and no log reads as
		// nought per cent however much work went into it.
		if p.GoalTarget > 0 && p.Status == models.ProjectDone {
			for k, u := range projectUpdates {
				class := s.classrooms[k%len(s.classrooms)]
				id := class.ID
				var classID *uint
				if u.Amount > 0 {
					classID = &id
				}
				if err := s.tx.Create(&models.ProjectUpdate{
					ProjectID:   project.ID,
					Body:        u.Body,
					Amount:      u.Amount,
					ClassroomID: classID,
					RecordedBy:  author,
					CreatedAt:   startsOn.AddDate(0, 0, k*2),
				}).Error; err != nil {
					return err
				}
				s.made("layihə qeydi", 1)
			}
		}

		// And the readers taking part in the one that is running.
		if p.Reading && project.ChallengeID != nil {
			if err := s.joinChallenge(*project.ChallengeID, audience, startsOn); err != nil {
				return err
			}
		}
	}
	return nil
}

// challengeFor is the reading list behind a campaign: the challenge readers
// join, with five of the branch's books on it.
func (s *seeder) challengeFor(title, description string, startsAt, endsAt time.Time, author uint) (*models.Challenge, error) {
	var editions []uint
	s.tx.Model(&models.Book{}).
		Where("branch_id = ? AND edition_id IS NOT NULL", s.branch.ID).
		Order("id").Limit(5).Pluck("edition_id", &editions)
	if len(editions) == 0 {
		return nil, nil
	}

	var ch models.Challenge
	err := s.tx.Where("school_id = ? AND title = ?", s.school.ID, title).First(&ch).Error
	if err == nil {
		return &ch, nil
	}
	if err != gorm.ErrRecordNotFound {
		return nil, err
	}

	branchID := s.branch.ID
	ch = models.Challenge{
		SchoolID:    s.school.ID,
		BranchID:    &branchID,
		Title:       title,
		Description: description,
		Scope:       "BRANCH",
		StartsAt:    startsAt,
		EndsAt:      endsAt,
		CreatedBy:   author,
		CreatedAt:   startsAt.AddDate(0, 0, -7),
		// Four questions drawn from the pool, ninety seconds each — the
		// settings a teacher would pick. The pool itself is left empty on
		// purpose; see the note on seedProjects.
		QuizSeconds: 90,
		QuizDraw:    4,
	}
	if err := s.tx.Create(&ch).Error; err != nil {
		return nil, err
	}
	s.made("müsabiqə", 1)

	for i, ed := range editions {
		if err := s.tx.Create(&models.ChallengeBook{
			ChallengeID: ch.ID,
			EditionID:   ed,
			Sort:        i,
		}).Error; err != nil {
			return nil, err
		}
		s.made("müsabiqə kitabı", 1)
	}
	return &ch, nil
}

// joinChallenge signs the audience's readers up and records what they have
// already read of it.
//
// Progress is taken from the loans they actually have, not invented: a reader
// is marked as having read a book when the library lent it to them and got it
// back. A standings table that disagrees with the circulation history behind
// it is the kind of thing somebody in the audience notices.
func (s *seeder) joinChallenge(challengeID uint, audience []models.Classroom, startsAt time.Time) error {
	inAudience := map[uint]bool{}
	for _, c := range audience {
		inAudience[c.ID] = true
	}

	var books []uint
	s.tx.Model(&models.ChallengeBook{}).
		Where("challenge_id = ?", challengeID).
		Order("sort").Pluck("edition_id", &books)
	if len(books) == 0 {
		return nil
	}

	joined, progressed := 0, 0
	for i, st := range s.students {
		if st.ClassroomID == nil || !inAudience[*st.ClassroomID] {
			continue
		}
		// Not everybody joins. A sign-up sheet with every single name on it
		// is the one number nobody believes.
		if i%4 == 3 {
			continue
		}

		res := s.tx.Exec(
			"INSERT INTO challenge_participants (challenge_id, user_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING",
			challengeID, st.UserID, startsAt.AddDate(0, 0, i%10))
		if res.Error != nil {
			return res.Error
		}
		joined += int(res.RowsAffected)

		for _, ed := range books {
			// Did the library lend them this book and get it back?
			var read int64
			s.tx.Model(&models.Loan{}).
				Joins("JOIN book_copies ON book_copies.id = loans.book_copy_id").
				Joins("JOIN books ON books.id = book_copies.book_id").
				Where("loans.student_id = ? AND books.edition_id = ? AND loans.return_date IS NOT NULL", st.UserID, ed).
				Count(&read)
			if read == 0 {
				continue
			}

			var reviewed int64
			s.tx.Model(&models.Review{}).
				Joins("JOIN editions ON editions.work_id = reviews.work_id").
				Where("reviews.user_id = ? AND editions.id = ?", st.UserID, ed).
				Count(&reviewed)

			var existing models.ChallengeProgress
			err := s.tx.Where("challenge_id = ? AND user_id = ? AND edition_id = ?", challengeID, st.UserID, ed).
				First(&existing).Error
			if err == nil {
				continue
			}
			if err != gorm.ErrRecordNotFound {
				return err
			}

			if err := s.tx.Create(&models.ChallengeProgress{
				ChallengeID: challengeID,
				UserID:      st.UserID,
				EditionID:   ed,
				Read:        true,
				Reviewed:    reviewed > 0,
				UpdatedAt:   time.Now().AddDate(0, 0, -(i % 20)),
			}).Error; err != nil {
				return err
			}
			progressed++
		}
	}

	s.made("müsabiqə iştirakçısı", joined)
	s.made("müsabiqədə oxunan kitab", progressed)
	return nil
}

// anAdmin is the platform admin, used as the author when the branch has no
// librarian of its own.
func (s *seeder) anAdmin() uint {
	var id uint
	s.tx.Model(&models.User{}).Where("role = 'admin'").Order("id").Limit(1).Pluck("id", &id)
	return id
}

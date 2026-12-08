package main

import (
	"time"

	"gorm.io/gorm"

	"school-library-system/models"
)

// seedDerslik stocks the textbook side of the library and runs some of it
// through the request queue.
//
// It is a separate world from the catalogue on purpose — see the comment at
// the top of models/derslik.go. Textbooks are held in class sets, issued to a
// whole classroom and counted back in, so the quantities here are in the
// twenties and the accounting is per classroom rather than per child.
func (s *seeder) seedDerslik() error {
	books, err := s.seedTextbooks()
	if err != nil {
		return err
	}
	if len(books) == 0 || len(s.classrooms) == 0 {
		return nil
	}
	return s.seedTextbookRequests(books)
}

func (s *seeder) seedTextbooks() ([]models.Textbook, error) {
	var out []models.Textbook
	made := 0

	for i, t := range textbookTitles {
		var tb models.Textbook
		err := s.tx.Where("branch_id = ? AND title = ?", s.branch.ID, t.Title).First(&tb).Error
		if err == nil {
			out = append(out, tb)
			continue
		}
		if err != gorm.ErrRecordNotFound {
			return nil, err
		}

		var subjectID *uint
		if sub, ok := s.subjects[t.Subject]; ok {
			subjectID = &sub.ID
		}

		tb = models.Textbook{
			BranchID:  s.branch.ID,
			SubjectID: subjectID,
			Grade:     t.Grade,
			Title:     t.Title,
			Publisher: textbookPublishers[i%len(textbookPublishers)],
			// The ministry reissues these; a year or two back is right.
			Year:     time.Now().Year() - 1 - i%3,
			Language: "Azərbaycan",
			// A class set plus spares, which is what a school actually buys:
			// children arrive mid-year and covers come off.
			TotalCopies: 28 + i%9,
			PageCount:   120 + (i*17)%140,
		}
		if err := s.tx.Create(&tb).Error; err != nil {
			return nil, err
		}
		out = append(out, tb)
		made++
	}

	s.made("dərslik", made)
	return out, nil
}

// seedTextbookRequests puts something in every state the queue has, because a
// queue that only ever shows PENDING does not demonstrate what the screen is
// for. The collected ones also get their movements, so what a class is
// holding is derived from a real ledger rather than asserted.
func (s *seeder) seedTextbookRequests(books []models.Textbook) error {
	// Every status worth showing, in the order a request passes through them.
	// The collected one is first so the issue ledger is not empty.
	plan := []struct {
		Status string
		Kind   string
	}{
		{models.ReqCollected, models.ReqInitial},
		{models.ReqCollected, models.ReqInitial},
		{models.ReqReady, models.ReqInitial},
		{models.ReqPreparing, models.ReqExtra},
		{models.ReqPending, models.ReqInitial},
		{models.ReqPending, models.ReqReplacement},
		{models.ReqRejected, models.ReqExtra},
	}

	now := time.Now()
	requests, lines, movements := 0, 0, 0
	librarian := s.aLibrarian()

	for i, p := range plan {
		class := s.classrooms[i%len(s.classrooms)]

		teacherID := s.teacherOf(class)
		if teacherID == 0 {
			continue
		}

		// One request per class per status: enough to make a second run find
		// what it made the first time.
		var have int64
		s.tx.Model(&models.TextbookRequest{}).
			Where("classroom_id = ? AND status = ? AND kind = ?", class.ID, p.Status, p.Kind).
			Count(&have)
		if have > 0 {
			continue
		}

		// The titles this class's grade actually uses.
		var forGrade []models.Textbook
		for _, b := range books {
			if b.Grade == class.Grade {
				forGrade = append(forGrade, b)
			}
		}
		if len(forGrade) == 0 {
			continue
		}

		note := requestNotes[i%len(requestNotes)]
		raised := now.AddDate(0, 0, -(5 + i*4))
		pickup := raised.AddDate(0, 0, 3)
		returnBy := s.year.EndsOn

		req := models.TextbookRequest{
			BranchID:       s.branch.ID,
			SchoolID:       s.school.ID,
			ClassroomID:    class.ID,
			AcademicYearID: &s.year.ID,
			TeacherID:      teacherID,
			Kind:           p.Kind,
			Status:         p.Status,
			PickupOn:       &pickup,
			ReturnBy:       &returnBy,
			Note:           note.Teacher,
			CreatedAt:      raised,
		}

		// What the desk has done with it. A request past PENDING carries the
		// librarian who handled it and the timestamps the screen prints.
		switch p.Status {
		case models.ReqPreparing:
			req.DeskNote = note.Desk
			req.HandledBy = ptrOrNil(librarian)
		case models.ReqReady:
			ready := raised.AddDate(0, 0, 1)
			req.DeskNote = note.Desk
			req.HandledBy = ptrOrNil(librarian)
			req.ReadyAt = &ready
		case models.ReqCollected:
			ready := raised.AddDate(0, 0, 1)
			collected := raised.AddDate(0, 0, 2)
			req.DeskNote = note.Desk
			req.HandledBy = ptrOrNil(librarian)
			req.ReadyAt = &ready
			req.CollectedAt = &collected
		case models.ReqRejected:
			req.DeskNote = note.Desk
			req.HandledBy = ptrOrNil(librarian)
		}

		if err := s.tx.Create(&req).Error; err != nil {
			return err
		}
		requests++

		// An initial request is the whole set for the class; an extra or a
		// replacement is one or two titles.
		wanted := forGrade
		if p.Kind != models.ReqInitial && len(forGrade) > 2 {
			wanted = forGrade[:2]
		}

		for k, b := range wanted {
			qty := s.opt.perClass
			if qty == 0 {
				qty = 20
			}
			if p.Kind == models.ReqExtra {
				qty = 2
			}
			if p.Kind == models.ReqReplacement {
				qty = 1
			}

			approved := 0
			if p.Status == models.ReqReady || p.Status == models.ReqCollected || p.Status == models.ReqPreparing {
				approved = qty
			}

			if err := s.tx.Create(&models.TextbookRequestLine{
				RequestID:    req.ID,
				TextbookID:   b.ID,
				QtyRequested: qty,
				QtyApproved:  approved,
			}).Error; err != nil {
				return err
			}
			lines++

			// Collected means the books are with the class, and that is a fact
			// about the ledger, not about the request's status column.
			if p.Status != models.ReqCollected {
				continue
			}
			reqID := req.ID
			if err := s.tx.Create(&models.TextbookMovement{
				BranchID:       s.branch.ID,
				ClassroomID:    class.ID,
				TextbookID:     b.ID,
				AcademicYearID: &s.year.ID,
				RequestID:      &reqID,
				Kind:           models.MoveIssue,
				Qty:            approved,
				Note:           movementNotes[0],
				RecordedBy:     librarian,
				CreatedAt:      *req.CollectedAt,
			}).Error; err != nil {
				return err
			}
			movements++

			// One title in each collected set has lost a copy and another has
			// damage. Both are things the screen has a column for and neither
			// shows up without a movement to put it there.
			if k == 1 {
				if err := s.tx.Create(&models.TextbookMovement{
					BranchID:       s.branch.ID,
					ClassroomID:    class.ID,
					TextbookID:     b.ID,
					AcademicYearID: &s.year.ID,
					Kind:           models.MoveLost,
					Qty:            1,
					Note:           movementNotes[1],
					RecordedBy:     librarian,
					CreatedAt:      req.CollectedAt.AddDate(0, 1, 0),
				}).Error; err != nil {
					return err
				}
				movements++
			}
			if k == 2 {
				if err := s.tx.Create(&models.TextbookMovement{
					BranchID:       s.branch.ID,
					ClassroomID:    class.ID,
					TextbookID:     b.ID,
					AcademicYearID: &s.year.ID,
					Kind:           models.MoveDamaged,
					Qty:            2,
					Note:           movementNotes[2],
					RecordedBy:     librarian,
					CreatedAt:      req.CollectedAt.AddDate(0, 1, 5),
				}).Error; err != nil {
					return err
				}
				movements++
			}
		}
	}

	s.made("dərslik sorğusu", requests)
	s.made("sorğu sətri", lines)
	s.made("dərslik hərəkəti", movements)
	return nil
}

// teacherOf is a teacher who takes this class, which is who a request comes
// from. Zero when the class has none — the request is skipped rather than
// attributed to somebody who does not teach them.
func (s *seeder) teacherOf(c models.Classroom) uint {
	var id uint
	s.tx.Table("classroom_teachers").
		Where("classroom_id = ?", c.ID).
		Order("teacher_user_id").
		Limit(1).
		Pluck("teacher_user_id", &id)
	return id
}

func ptrOrNil(id uint) *uint {
	if id == 0 {
		return nil
	}
	return &id
}

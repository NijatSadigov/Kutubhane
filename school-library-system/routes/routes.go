package routes

import (
	"strings"
	"time"

	"school-library-system/handlers"
	"school-library-system/middleware"

	"github.com/gofiber/fiber/v2"
	"github.com/gofiber/fiber/v2/middleware/limiter"
)

func Setup(app *fiber.App) {

	// ... (Public Routes) ...
	//
	// The three below are the front door: no token is needed to reach them, so
	// they are the only places an outsider can spend the server's time or
	// guess at something. They are the only routes that are rate limited.
	app.Post("/api/register", guessLimiter(), handlers.Register)
	app.Post("/api/login", loginLimiter(), handlers.Login)
	app.Get("/api/registration-tokens/validate/:token", guessLimiter(), handlers.ValidateRegistrationToken)

	// Public aggregate stats for the landing page (no auth, no PII)
	app.Get("/api/public/stats", handlers.GetPublicStats)
	// Books for the logged-out landing page: bibliographic facts and loan
	// counts only, never who borrowed what.
	app.Get("/api/public/books", handlers.GetPublicBooks)
	app.Get("/api/public/challenge", handlers.GetPublicChallenge)
	// The logged-out site: browse the catalogue and read reviews with the
	// authors reduced to initials. See handlers/public.go.
	app.Get("/api/public/catalog", handlers.GetPublicCatalogue)
	app.Get("/api/public/works/:id/reviews", handlers.GetPublicWorkReviews)
	app.Get("/api/public/reviews", handlers.GetPublicReviews)
	app.Get("/api/public/challenges", handlers.GetPublicChallenges)

	// An audio book's sound, for an <audio> element, which cannot send the
	// login header. The link itself is the permission: signed for one reader
	// and one track, and good for a few hours (handlers/ebook_audio.go).
	app.Get("/api/audio-stream/:track/:seq", handlers.StreamAudioPart)

	api := app.Group("/api", middleware.IsAuthenticated)

	// ... (Session Routes) ...
	api.Get("/user", handlers.User)
	api.Post("/logout", handlers.Logout)
	api.Put("/profile", handlers.UpdateProfile)

	// File uploads (covers, e-book PDFs) — librarians only
	api.Post("/upload/:kind", middleware.IsLibrarian, handlers.UploadFile)

	// ===========================
	// GLOBAL CATALOG (shared across every branch and school)
	// ===========================
	// Readable by any signed-in user: editions carry no branch data, and the
	// social layer will read the same records. Writes stay with the resolver
	// behind AddBook, so nobody edits a shared record by hand.
	api.Get("/catalog/search", handlers.SearchCatalog)
	api.Get("/catalog/editions/:id", handlers.GetEdition)
	// Reader-facing catalogue grid (myredbookshelf Catalogue screen).
	api.Get("/catalog/browse", handlers.BrowseCatalogue)

	// Community hub (Discover): all derived from loans and the reading diary.
	api.Get("/community/trending", handlers.GetTrending)
	api.Get("/community/readers", handlers.GetTopReaders)
	api.Get("/community/league", handlers.GetLeague)

	// ===========================
	// MY SHELF (the reader's own profile)
	// ===========================
	api.Get("/shelf", handlers.GetShelf)
	api.Post("/shelf", handlers.SetShelfStatus)
	api.Get("/shelf/summary", handlers.GetShelfSummary)
	api.Get("/shelf/badges", handlers.GetBadges)
	api.Post("/shelf/badges/:id/pin", handlers.PinBadge)
	api.Get("/shelf/goal", handlers.GetReadingGoal)
	api.Put("/shelf/goal", handlers.SetReadingGoal)
	api.Put("/shelf/bio", handlers.SetBio)
	api.Get("/notes", handlers.GetNotes)
	api.Post("/notes", handlers.SaveNote)
	api.Delete("/notes/:id", handlers.DeleteNote)

	// The reader's own bookings — a student could create a reservation but
	// never see or withdraw one.
	api.Get("/my-reservations", handlers.GetMyReservations)
	api.Delete("/reservation/:id", handlers.CancelMyReservation)

	// ===========================
	// REVIEWS & RATINGS
	// ===========================
	api.Get("/works/:id/reviews", handlers.GetWorkReviews)
	api.Get("/reviews/mine", handlers.GetMyReviews)

	// How a reader presents themselves, and who may look. The photo goes into
	// a queue rather than straight onto the profile: GetPhotoQueue below.
	api.Get("/profile/settings", handlers.GetProfileSettings)
	api.Put("/profile/settings", handlers.PutProfileSettings)
	api.Post("/profile/photo", handlers.UploadProfilePhoto)
	api.Delete("/profile/photo", handlers.DeleteProfilePhoto)

	// Somebody else's profile. The only place a shelf is built for a person
	// who is not its owner, so the only place the visibility toggles bite.
	api.Get("/profiles/:id", handlers.GetPublicProfile)
	api.Post("/reviews", handlers.CreateReview)
	api.Delete("/reviews/:id", handlers.DeleteReview)
	api.Post("/reviews/:id/vote", handlers.VoteReview)
	api.Post("/reviews/:id/replies", handlers.ReplyToReview)
	api.Post("/reviews/:id/report", handlers.ReportReview)

	// The other end of that report. IsTeacher admits a teacher, a librarian,
	// the administration and a platform admin — a teacher moderating is what
	// the design asks for, and until now a teacher could not moderate at all.
	api.Get("/moderation/reports", middleware.IsTeacher, handlers.GetModerationReports)
	api.Put("/moderation/reports/:id", middleware.IsTeacher, handlers.ResolveModerationReport)
	api.Put("/moderation/reviews/:id/unhide", middleware.IsTeacher, handlers.UnhideReview)

	// Profile photos. A librarian's own pupils only, and a librarian rather
	// than a teacher: it is the desk that answers for what a child's profile
	// shows the rest of the school.
	api.Get("/moderation/photos", middleware.IsLibrarian, handlers.GetPhotoQueue)
	api.Put("/moderation/photos/:id", middleware.IsLibrarian, handlers.DecidePhoto)
	api.Get("/community/reviews", handlers.GetRecentReviews)
	api.Get("/community/top-reviewer", handlers.GetTopReviewer)

	// ===========================
	// CHALLENGES
	// ===========================
	api.Get("/challenges", handlers.ListChallenges)
	api.Get("/challenges/:id", handlers.GetChallenge)
	api.Post("/challenges/:id/join", handlers.JoinChallenge)
	api.Post("/challenges/:id/read", handlers.MarkRead)
	api.Get("/challenges/:id/quiz", handlers.GetQuiz)
	api.Post("/challenges/:id/quiz", handlers.SubmitQuiz)
	// Authoring — the teacher's Challenge Builder. Staff only.
	api.Post("/challenges", middleware.IsLibrarian, handlers.CreateChallenge)
	api.Post("/challenges/:id/questions", middleware.IsLibrarian, handlers.AddQuizQuestion)
	api.Delete("/challenges/:id", middleware.IsLibrarian, handlers.DeleteChallenge)

	// ... (Student Routes) ...
	api.Get("/books", handlers.GetBooks)
	api.Get("/my-library/:id", handlers.GetMyLibrary)
	api.Get("/student/:id/stats", handlers.GetStudentStats)
	// The branch's lending rules, readable by anyone in it: the reservation
	// form needs the caps it must stay inside.
	api.Get("/loan-policy", handlers.GetLoanPolicy)

	api.Post("/reservation", handlers.RequestReservation)
	api.Get("/books/:id", handlers.GetBookDetails)

	// Reading diary (student writes own; owner or scoped staff read)
	api.Post("/reading-log", handlers.AddReadingLog)
	api.Get("/reading-log/:loanId", handlers.GetLoanReadingLogs)
	api.Get("/student/:id/reading", handlers.GetStudentReading)
	api.Get("/student/:id/holds", handlers.GetStudentHolds)

	// Book requests — student asks for a book the branch lacks
	api.Post("/book-requests", handlers.CreateBookRequest)
	api.Get("/book-requests/mine", handlers.GetMyBookRequests)

	// ===========================
	// LIBRARIAN ROUTES
	// ===========================

	// Inventory
	api.Post("/books", middleware.IsLibrarian, handlers.AddBook)
	api.Put("/books/:id", middleware.IsLibrarian, handlers.UpdateBook)
	api.Delete("/books/:id", middleware.IsLibrarian, handlers.DeleteBook)
	api.Post("/books/bulk", middleware.IsLibrarian, handlers.BulkUploadBooks)

	api.Post("/books/copy", middleware.IsLibrarian, handlers.AddCopy)
	api.Put("/copy/:id", middleware.IsLibrarian, handlers.UpdateCopy)
	api.Delete("/copy/:id", middleware.IsLibrarian, handlers.DeleteCopy)

	// Branch policy settings (borrow limit + max pickup days) and per-student override
	api.Get("/branch-settings", middleware.IsLibrarian, handlers.GetBranchSettings)
	api.Put("/branch-settings", middleware.IsLibrarian, handlers.UpdateBranchSettings)
	api.Get("/loan-limit", middleware.IsLibrarian, handlers.GetLoanLimit)
	api.Put("/loan-limit", middleware.IsLibrarian, handlers.SetLoanLimit)
	api.Put("/student/:id/limit", middleware.IsLibrarian, handlers.SetStudentLimit)
	api.Put("/student/:id/class", middleware.IsLibrarian, handlers.SetStudentClass)

	// Loan Operations
	api.Post("/loan", middleware.IsLibrarian, handlers.CreateLoan)
	api.Post("/return/:id", middleware.IsLibrarian, handlers.ReturnBook)

	api.Put("/loans/:id", middleware.IsLibrarian, handlers.UpdateLoan)
	api.Get("/loans", middleware.IsLibrarian, handlers.GetActiveLoans)

	// Reservation Operations
	api.Get("/reservations", middleware.IsLibrarian, handlers.GetAllReservations)
	api.Post("/reservation/:id", middleware.IsLibrarian, handlers.HandleReservation)
	api.Post("/reservation/:id/issue", middleware.IsLibrarian, handlers.IssueReservation)

	// Book requests — librarian queue for their branch
	api.Get("/book-requests", middleware.IsLibrarian, handlers.GetBranchBookRequests)
	api.Put("/book-requests/:id", middleware.IsLibrarian, handlers.UpdateBookRequestStatus)

	// Texniki dəstək — a librarian raising something with the school
	// administration. Branch-scoped: the author's own branch raised it.
	api.Post("/tickets", middleware.IsLibrarian, handlers.CreateTicket)
	api.Get("/tickets", middleware.IsLibrarian, handlers.GetBranchTickets)
	api.Get("/tickets/:id", middleware.IsLibrarian, handlers.GetTicket)
	api.Post("/tickets/:id/replies", middleware.IsLibrarian, handlers.ReplyToTicket)
	api.Post("/tickets/:id/seen", middleware.IsLibrarian, handlers.MarkTicketSeen)
	api.Put("/tickets/:id/close", middleware.IsLibrarian, handlers.CloseTicket)

	// Class & Student Data
	api.Get("/class-list", middleware.IsLibrarian, handlers.GetClassList)

	// Circulation desk: KPIs, today's counter activity and the overdue list.
	api.Get("/desk/summary", middleware.IsLibrarian, handlers.GetDeskSummary)

	// The desk's "send a reminder" on an overdue row. A deliberate human
	// action rather than a nightly sweep, so it is a write the librarian makes.
	api.Post("/desk/overdue/remind", middleware.IsLibrarian, handlers.RemindOverdue)

	// Layihələr — the school's reading projects and campaigns. Guarded by
	// IsTeacher, which admits the library, the administration and teachers:
	// a class-against-class campaign is a teacher's business too, and the
	// handlers scope a branch caller to their own branch plus the school-wide
	// ones.
	api.Get("/projects", middleware.IsTeacher, handlers.GetProjects)
	api.Post("/projects", middleware.IsTeacher, handlers.CreateProject)
	api.Get("/projects/:id", middleware.IsTeacher, handlers.GetProject)
	api.Put("/projects/:id", middleware.IsTeacher, handlers.UpdateProject)
	api.Delete("/projects/:id", middleware.IsTeacher, handlers.DeleteProject)
	api.Post("/projects/:id/updates", middleware.IsTeacher, handlers.AddProjectUpdate)
	api.Put("/projects/:id/classrooms", middleware.IsTeacher, handlers.SetProjectClassrooms)
	// Who the project is for: the whole school, named branches, named classes,
	// or partner schools. The handler enforces that a branch-scoped caller can
	// only aim at their own branch.
	api.Put("/projects/:id/audience", middleware.IsTeacher, handlers.SetProjectAudience)
	// The reading list and its quiz. A project with books runs as a Challenge,
	// so these keep that challenge in step rather than growing a second copy
	// of books, quizzes, sign-ups and standings.
	api.Put("/projects/:id/books", middleware.IsTeacher, handlers.SetProjectBooks)
	api.Post("/projects/:id/questions", middleware.IsTeacher, handlers.AddProjectQuestion)
	api.Delete("/projects/:id/questions/:qid", middleware.IsTeacher, handlers.DeleteProjectQuestion)
	// How the quiz is sat — the time limit, how many of the pool each reader
	// is asked, and whether readers may propose questions — and the library's
	// review of what they propose.
	api.Put("/projects/:id/quiz-settings", middleware.IsTeacher, handlers.SetQuizSettings)
	api.Get("/projects/:id/suggestions", middleware.IsTeacher, handlers.GetSuggestedQuestions)
	api.Put("/projects/:id/suggestions/:qid", middleware.IsTeacher, handlers.ReviewSuggestedQuestion)
	// A reader proposing a question for a challenge they are taking part in.
	api.Post("/challenges/:id/suggest", handlers.SuggestQuizQuestion)

	// Notifications. Deliberately not role-guarded: the recipients span
	// students, teachers, librarians and managers, and the scope is always the
	// caller's own user id rather than anything in the request.
	// Reading an e-book. The file is no longer a public URL under /uploads —
	// these check who is asking and whether the book is theirs to read.
	api.Get("/ebook/:id/info", handlers.GetEbookInfo)
	api.Get("/ebook/:id", handlers.GetEbook)
	// The e-reader writing the reading diary; one entry per book per day.
	api.Post("/ebook/:id/reading-log", handlers.LogScreenReading)

	// E-books as pages (models/ebook_pages.go). A librarian's browser turns
	// the PDF into pages and sends them one by one; readers get one page at a
	// time, with their name drawn into it, and keep their own marks.
	api.Post("/ebook/:id/pages/start", middleware.IsLibrarian, handlers.StartEbookPages)
	api.Post("/ebook/:id/pages/finish", middleware.IsLibrarian, handlers.FinishEbookPages)
	api.Post("/ebook/:id/pages/:seq", middleware.IsLibrarian, handlers.UploadEbookPage)
	api.Get("/ebook/:id/pages/:seq/image", handlers.GetEbookPage)
	api.Get("/ebook/:id/pages/:seq/words", handlers.GetEbookPageWords)
	api.Put("/ebook/:id/position", handlers.SaveReadingPosition)
	api.Get("/ebook/:id/annotations", handlers.ListAnnotations)
	api.Put("/ebook/:id/annotations/:client", handlers.SaveAnnotation)
	api.Delete("/ebook/:id/annotations/:client", handlers.DeleteAnnotation)
	api.Get("/annotations", handlers.ListMyAnnotations)
	// The e-reading section of the Oxuma page: the books this reader may open
	// on screen, and where they left off. Everything above is per-book; this
	// is the list you need before you know which book to ask about.
	api.Get("/my-ereading", handlers.GetMyEreading)

	// The audio book: narrations in chapter-sized parts, and where each page
	// starts in them. Staff make them; readers get them through /ebook/:id/info.
	api.Get("/ebook/:id/audio", middleware.IsLibrarian, handlers.ListAudioTracks)
	api.Post("/ebook/:id/audio", middleware.IsLibrarian, handlers.CreateAudioTrack)
	api.Put("/audio/:track", middleware.IsLibrarian, handlers.UpdateAudioTrack)
	api.Delete("/audio/:track", middleware.IsLibrarian, handlers.DeleteAudioTrack)
	api.Post("/audio/:track/parts", middleware.IsLibrarian, handlers.UploadAudioPart)
	api.Delete("/audio/:track/parts/:seq", middleware.IsLibrarian, handlers.DeleteAudioPart)
	api.Put("/audio/:track/marks", middleware.IsLibrarian, handlers.SaveAudioMarks)

	api.Get("/notifications", handlers.GetNotifications)
	api.Post("/notifications/seen", handlers.MarkNotificationsSeen)

	// Registration tokens (invite links)
	api.Get("/registration-tokens", middleware.IsLibrarian, handlers.GetRegistrationTokens)
	api.Post("/registration-tokens", middleware.IsLibrarian, handlers.CreateRegistrationToken)
	api.Delete("/registration-tokens/:id", middleware.IsLibrarian, handlers.DeleteRegistrationToken)

	// ===========================
	// SETTINGS & DYNAMIC CATEGORIES
	// ===========================

	// Authors
	api.Get("/authors", middleware.IsLibrarian, handlers.GetAuthors)
	api.Post("/authors", middleware.IsLibrarian, handlers.CreateAuthor)
	api.Put("/authors/:id", middleware.IsLibrarian, handlers.UpdateAuthor)
	api.Delete("/authors/:id", middleware.IsLibrarian, handlers.DeleteAuthor)

	// Publishers
	api.Get("/publishers", middleware.IsLibrarian, handlers.GetPublishers)
	api.Post("/publishers", middleware.IsLibrarian, handlers.CreatePublisher)
	api.Put("/publishers/:id", middleware.IsLibrarian, handlers.UpdatePublisher)
	api.Delete("/publishers/:id", middleware.IsLibrarian, handlers.DeletePublisher)

	// Topics
	api.Get("/topics", middleware.IsLibrarian, handlers.GetTopics)
	api.Post("/topics", middleware.IsLibrarian, handlers.CreateTopic)
	api.Put("/topics/:id", middleware.IsLibrarian, handlers.UpdateTopic)
	api.Delete("/topics/:id", middleware.IsLibrarian, handlers.DeleteTopic)

	// Genres
	api.Get("/genres", middleware.IsLibrarian, handlers.GetGenres)
	api.Post("/genres", middleware.IsLibrarian, handlers.CreateGenre)
	api.Put("/genres/:id", middleware.IsLibrarian, handlers.UpdateGenre)
	api.Delete("/genres/:id", middleware.IsLibrarian, handlers.DeleteGenre)

	// Frequencies
	api.Get("/frequencies", middleware.IsLibrarian, handlers.GetFrequencies)
	api.Post("/frequencies", middleware.IsLibrarian, handlers.CreateFrequency)
	api.Put("/frequencies/:id", middleware.IsLibrarian, handlers.UpdateFrequency)
	api.Delete("/frequencies/:id", middleware.IsLibrarian, handlers.DeleteFrequency)

	// Copy Conditions (Physical)
	api.Get("/copy-conditions", middleware.IsLibrarian, handlers.GetCopyConditions)
	api.Post("/copy-conditions", middleware.IsLibrarian, handlers.CreateCopyCondition)
	api.Put("/copy-conditions/:id", middleware.IsLibrarian, handlers.UpdateCopyCondition)
	api.Delete("/copy-conditions/:id", middleware.IsLibrarian, handlers.DeleteCopyCondition)

	// Copy Statuses (Demirbaş Durumu)
	api.Get("/copy-statuses", middleware.IsLibrarian, handlers.GetCopyStatuses)
	api.Post("/copy-statuses", middleware.IsLibrarian, handlers.CreateCopyStatus)
	api.Put("/copy-statuses/:id", middleware.IsLibrarian, handlers.UpdateCopyStatus)
	api.Delete("/copy-statuses/:id", middleware.IsLibrarian, handlers.DeleteCopyStatus)

	// Loan Statuses
	api.Get("/loan-statuses", middleware.IsLibrarian, handlers.GetLoanStatuses)
	api.Post("/loan-statuses", middleware.IsLibrarian, handlers.CreateLoanStatus)
	api.Put("/loan-statuses/:id", middleware.IsLibrarian, handlers.UpdateLoanStatus)
	api.Delete("/loan-statuses/:id", middleware.IsLibrarian, handlers.DeleteLoanStatus)

	// Reservation Statuses
	api.Get("/reservation-statuses", middleware.IsLibrarian, handlers.GetReservationStatuses)
	api.Post("/reservation-statuses", middleware.IsLibrarian, handlers.CreateReservationStatus)
	api.Put("/reservation-statuses/:id", middleware.IsLibrarian, handlers.UpdateReservationStatus)
	api.Delete("/reservation-statuses/:id", middleware.IsLibrarian, handlers.DeleteReservationStatus)

	// ===========================
	// ADMIN ROUTES
	// ===========================

	api.Post("/admin/school", middleware.IsAdmin, handlers.CreateSchool)
	api.Get("/admin/school", middleware.IsAdmin, handlers.GetAllSchools)
	api.Get("/admin/school/:id", middleware.IsAdmin, handlers.GetSchoolDetails)
	api.Delete("/admin/school/:id", middleware.IsAdmin, handlers.DeleteSchool)
	api.Put("/admin/school/:id", middleware.IsAdmin, handlers.UpdateSchool)

	api.Post("/admin/branch", middleware.IsAdmin, handlers.CreateBranch)
	api.Put("/admin/branch/:id", middleware.IsAdmin, handlers.UpdateBranch)
	api.Delete("/admin/branch/:id", middleware.IsAdmin, handlers.DeleteBranch)

	api.Post("/admin/librarian", middleware.IsAdmin, handlers.AddLibrarian)
	api.Put("/admin/librarian/:id", middleware.IsAdmin, handlers.UpdateLibrarian)
	api.Delete("/admin/librarian/:id", middleware.IsAdmin, handlers.RemoveLibrarian)

	// Managers are provisioned by the admin, one login per school (many allowed).
	api.Post("/admin/manager", middleware.IsAdmin, handlers.AddManager)
	api.Put("/admin/manager/:id", middleware.IsAdmin, handlers.UpdateManager)
	api.Delete("/admin/manager/:id", middleware.IsAdmin, handlers.RemoveManager)

	// Moving somebody between roles. One endpoint rather than one per pair,
	// because the work is the same three writes whichever way it goes — see
	// handlers/staffpeople.go for why it is a platform admin's and not a
	// school administrator's.
	api.Put("/admin/staff/:id/role", middleware.IsAdmin, handlers.ChangeStaffRole)

	// ===========================
	// MANAGER ROUTES (school-scoped; every handler enforces the caller's own school)
	// ===========================

	// School analytics. IsManager admits a school administrator and a platform
	// admin; the school comes from the caller's identity, never the query.
	api.Get("/analytics/school", middleware.IsManager, handlers.GetSchoolAnalytics)

	api.Get("/manager/school", middleware.IsManager, handlers.GetMySchool)
	api.Put("/manager/school", middleware.IsManager, handlers.ManagerUpdateSchool)
	api.Get("/manager/students", middleware.IsManager, handlers.ManagerGetStudents)
	api.Get("/manager/librarian-stats", middleware.IsManager, handlers.ManagerLibrarianStats)

	// Manager read-only workspace into any branch of their school
	api.Get("/manager/branch/:branchId/books", middleware.IsManager, handlers.ManagerGetBranchBooks)
	api.Get("/manager/branch/:branchId/loans", middleware.IsManager, handlers.ManagerGetBranchLoans)
	api.Get("/manager/branch/:branchId/reservations", middleware.IsManager, handlers.ManagerGetBranchReservations)

	api.Post("/manager/branch", middleware.IsManager, handlers.ManagerCreateBranch)
	api.Put("/manager/branch/:id", middleware.IsManager, handlers.ManagerUpdateBranch)
	api.Delete("/manager/branch/:id", middleware.IsManager, handlers.ManagerDeleteBranch)

	api.Post("/manager/librarian", middleware.IsManager, handlers.ManagerAddLibrarian)
	api.Put("/manager/librarian/:id", middleware.IsManager, handlers.ManagerUpdateLibrarian)
	api.Delete("/manager/librarian/:id", middleware.IsManager, handlers.ManagerRemoveLibrarian)

	// Manager sees/handles book requests across their whole school
	api.Get("/manager/book-requests", middleware.IsManager, handlers.GetSchoolBookRequests)
	api.Put("/manager/book-requests/:id", middleware.IsManager, handlers.ManagerUpdateBookRequestStatus)

	/* ------------------------------------------------- dərslik system */

	// The school's structure. Reading is open to any member of staff (and a
	// teacher sees only their own classes); changing it belongs to the school
	// administration, which IsManager admits along with a platform admin.
	api.Get("/academic-years", middleware.IsTeacher, handlers.GetAcademicYears)
	api.Post("/academic-years", middleware.IsManager, handlers.CreateAcademicYear)
	api.Put("/academic-years/:id/current", middleware.IsManager, handlers.SetCurrentAcademicYear)
	// Promoting the school a year: 7-A becomes 8-A and the top year leaves.
	// The preview changes nothing and the apply cannot be undone, which is why
	// they are two calls rather than one.
	api.Get("/academic-years/rollover/preview", middleware.IsManager, handlers.PreviewRollover)
	api.Post("/academic-years/rollover", middleware.IsManager, handlers.ApplyRollover)

	api.Get("/branches", middleware.IsTeacher, handlers.GetSchoolBranches)
	api.Get("/subjects", middleware.IsTeacher, handlers.GetSubjects)
	api.Post("/subjects", middleware.IsManager, handlers.CreateSubject)
	api.Delete("/subjects/:id", middleware.IsManager, handlers.DeleteSubject)

	// The teacher's class dashboard: how the children they take are reading.
	// Which classes comes from the dərslik link; which children from the
	// grade/class_group pair every reading feature groups on.
	api.Get("/teacher/classes", middleware.IsTeacher, handlers.GetTeacherClasses)
	api.Get("/teacher/class", middleware.IsTeacher, handlers.GetTeacherClassDashboard)

	api.Get("/classrooms", middleware.IsTeacher, handlers.GetClassrooms)
	api.Post("/classrooms", middleware.IsManager, handlers.CreateClassroom)
	api.Put("/classrooms/:id/teachers", middleware.IsManager, handlers.SetClassroomTeachers)
	api.Put("/classrooms/:id/students", middleware.IsManager, handlers.SetClassroomStudents)
	api.Get("/classrooms/:id/students", middleware.IsTeacher, handlers.GetClassroomStudents)
	api.Get("/school-students", middleware.IsManager, handlers.GetSchoolStudents)
	api.Put("/students/:id/status", middleware.IsManager, handlers.SetStudentStatus)

	api.Get("/teachers", middleware.IsTeacher, handlers.GetTeachers)
	api.Post("/teachers", middleware.IsManager, handlers.AddTeacher)
	// A teacher could be created and then never renamed, moved or removed —
	// the dərslik screen that made them needed nothing else, and the staff
	// screen that manages everybody else did not know about them.
	api.Put("/teachers/:id", middleware.IsManager, handlers.UpdateTeacher)
	api.Delete("/teachers/:id", middleware.IsManager, handlers.RemoveTeacher)

	// The dərslik catalogue is the branch's own; only the library edits it.
	api.Get("/textbooks", middleware.IsTeacher, handlers.GetTextbooks)
	api.Post("/textbooks", middleware.IsLibrarian, handlers.CreateTextbook)
	api.Put("/textbooks/:id", middleware.IsLibrarian, handlers.UpdateTextbook)
	api.Delete("/textbooks/:id", middleware.IsLibrarian, handlers.DeleteTextbook)

	// Requests: a teacher raises and withdraws, the library prepares and hands
	// over. Both read the same list, scoped to what each may see.
	api.Get("/textbook-requests", middleware.IsTeacher, handlers.GetTextbookRequests)
	api.Post("/textbook-requests", middleware.IsTeacher, handlers.CreateTextbookRequest)
	api.Get("/textbook-requests/:id", middleware.IsTeacher, handlers.GetTextbookRequest)
	api.Put("/textbook-requests/:id/cancel", middleware.IsTeacher, handlers.CancelTextbookRequest)
	api.Put("/textbook-requests/:id", middleware.IsLibrarian, handlers.HandleTextbookRequest)
	api.Post("/textbook-requests/:id/issue", middleware.IsLibrarian, handlers.IssueTextbookRequest)

	// What a class holds, and the ledger behind it.
	api.Get("/classroom-holdings", middleware.IsTeacher, handlers.GetClassroomHoldings)
	api.Post("/textbook-movements", middleware.IsTeacher, handlers.RecordTextbookMovement)
	// The end of the year: a whole class set in one atomic write, rather than
	// one dialog per title.
	api.Post("/textbook-movements/bulk", middleware.IsTeacher, handlers.BulkTextbookMovements)
	api.Get("/textbook-movements", middleware.IsLibrarian, handlers.GetTextbookMovements)

	// The support queue. IsManager admits a manager and an admin; the handlers
	// then scope a manager to their own school and let an admin see every one.
	api.Get("/manager/tickets", middleware.IsManager, handlers.GetQueueTickets)
	api.Get("/manager/tickets/:id", middleware.IsManager, handlers.GetQueueTicket)
	api.Put("/manager/tickets/:id", middleware.IsManager, handlers.UpdateQueueTicketStatus)
	api.Post("/manager/tickets/:id/replies", middleware.IsManager, handlers.ReplyToQueueTicket)
	api.Post("/manager/tickets/:id/seen", middleware.IsManager, handlers.MarkQueueTicketSeen)
}

/* ------------------------------------------------- the front door's limits */

// loginLimiter slows password guessing without getting in a classroom's way.
//
// SkipSuccessfulRequests is what makes that possible: a sign-in that works
// costs nothing, so thirty children arriving at nine o'clock are not rationed.
// Only wrong passwords count, which is the thing worth counting.
//
// The key is the address *and* the e-mail. On the e-mail alone, a stranger
// could lock a named teacher out by failing ten times on purpose. On the
// address alone, a school behind one NAT would share a single budget and the
// tenth person to mistype their password would lock out the eleventh. Together,
// each person at each address gets their own.
//
// Ten tries per five minutes leaves a forgetful child room and leaves a
// guesser two attempts a minute, which is no way to find a password.
func loginLimiter() fiber.Handler {
	return limiter.New(limiter.Config{
		Max:                    10,
		Expiration:             5 * time.Minute,
		SkipSuccessfulRequests: true,
		KeyGenerator: func(c *fiber.Ctx) string {
			var body struct {
				Email string `json:"email"`
			}
			// A malformed body leaves the e-mail blank, which buckets all of
			// them together per address — fine, since none of them can sign in.
			_ = c.BodyParser(&body)
			return c.IP() + "|" + strings.ToLower(strings.TrimSpace(body.Email))
		},
		LimitReached: func(c *fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{
				"error": "Too many attempts. Wait a few minutes and try again.",
				"code":  "RATE_LIMITED",
			})
		},
	})
}

// guessLimiter is the backstop on the other two public routes.
//
// Neither is really guessable — a registration token is 128 bits — so this is
// about the cost of being asked, not about the odds of an answer. Sixty a
// minute per address is far above a class signing up together in one room and
// far below anything worth doing to a server.
func guessLimiter() fiber.Handler {
	return limiter.New(limiter.Config{
		Max:        60,
		Expiration: time.Minute,
		LimitReached: func(c *fiber.Ctx) error {
			return c.Status(fiber.StatusTooManyRequests).JSON(fiber.Map{
				"error": "Too many requests. Wait a minute and try again.",
				"code":  "RATE_LIMITED",
			})
		},
	})
}

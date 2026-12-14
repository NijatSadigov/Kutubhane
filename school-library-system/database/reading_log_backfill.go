package database

import "log"

// BackfillReadingLogEditions gives every diary entry written before the diary
// knew its books the edition of the copy it was about, and marks it as read on
// paper.
//
// An entry used to know only its loan. Screen entries have no loan, so the
// edition is now what says which book an entry is about, and what anything
// reading the diary by book — assignments above all — will look up. An old
// entry left without one would simply be invisible to that.
//
// Idempotent: only entries still without an edition are touched. An entry
// whose holding has no catalogue edition behind it stays without one, which is
// the truth about it; it still counts by its loan, as it always did.
func BackfillReadingLogEditions() {
	res := DB.Exec(`
		UPDATE reading_logs
		   SET edition_id = books.edition_id
		  FROM loans
		  JOIN book_copies ON book_copies.id = loans.book_copy_id
		  JOIN books ON books.id = book_copies.book_id
		 WHERE reading_logs.loan_id = loans.id
		   AND reading_logs.edition_id IS NULL
		   AND books.edition_id IS NOT NULL`)
	if res.Error != nil {
		log.Printf("[diary] WARNING: could not give diary entries their edition (%v). Old entries will not be found by book until this succeeds.", res.Error)
		return
	}
	if res.RowsAffected > 0 {
		log.Printf("[diary] gave %d diary entries their edition", res.RowsAffected)
	}

	// The column is added with PAPER as its default, so this only matters for
	// a database where the column was created some other way.
	DB.Exec(`UPDATE reading_logs SET source = 'PAPER' WHERE source IS NULL OR source = ''`)
}

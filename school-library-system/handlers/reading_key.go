package handlers

// readingKey is the SQL expression for which book a diary entry is about: its
// edition ('E' and the edition id), or, for a holding with no catalogue
// edition behind it, its loan ('L' and the loan id).
//
// Every query that groups the diary by book uses this, and nothing else. It
// used to be GROUP BY loan_id everywhere, which was right while every entry had
// a loan. A screen entry has none, so loan_id alone would have lumped every
// book a child read on screen into one NULL "book" — and the queries that join
// a period's progress to the progress before it would never have matched,
// counting the whole of a screen book again in every period.
//
// The edition comes first so that one book is one book however it is read.
// Keyed by loan, a child who read to page 100 on paper and on to 150 on
// screen had read 250 pages of two books; keyed by edition it is 150 of one.
// The same goes for borrowing a book a second time to finish it. What this
// gives up: reading a finished book again adds no pages, since its furthest
// page is already the last one. GetStudentReading groups the same way in Go.
//
// table is the table name or alias the query uses for reading_logs.
func readingKey(table string) string {
	return "COALESCE('E' || " + table + ".edition_id, 'L' || " + table + ".loan_id)"
}

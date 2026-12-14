package handlers

// readingKey is the SQL expression for which book a diary entry is about: one
// value per paper loan ('L' and the loan id), one per edition read on screen
// ('E' and the edition id).
//
// Every query that groups the diary by book uses this, and nothing else. It
// used to be GROUP BY loan_id everywhere, which was right while every entry had
// a loan. A screen entry has none, so loan_id alone would have lumped every
// book a child read on screen into one NULL "book" — and the queries that join
// a period's progress to the progress before it would never have matched,
// counting the whole of a screen book again in every period.
//
// Paper keeps its old meaning exactly: one loan, one book, even when the same
// title is borrowed twice. Screen reading of a title is one book however many
// times it is opened.
//
// table is the table name or alias the query uses for reading_logs.
func readingKey(table string) string {
	return "COALESCE('L' || " + table + ".loan_id, 'E' || " + table + ".edition_id)"
}

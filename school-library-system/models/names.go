package models

import "strings"

// Names, in one place.
//
// The contract is at the top of user.go and worth repeating where the code
// that keeps it lives:
//
//	Name    is the full display name. Everything that prints a person prints
//	        this, and nothing composes a display name from parts.
//	Surname is the family-name part of it, for sorting and formal listings.
//
// A form that collects the two parts separately sends both and the server
// composes Name from them, which is what ComposeName does. A caller that sends
// only a name — everything written before Surname existed, the reader sign-up
// included — gets the old behaviour exactly: Name is what they sent and
// Surname stays empty.
//
// That asymmetry is the point. A row with an empty Surname still displays
// correctly; only its position in a surname-ordered list is a guess.
//
// This lives in models rather than handlers because cmd/createadmin needs it
// too, and two definitions of where the separator goes is how the console and
// the command line end up disagreeing about somebody's name.

// ComposeName returns the (Name, Surname) pair to store for a submitted given
// name and family name.
//
// It tolerates either being blank, because both shapes of caller are real: the
// console's staff form sends two parts, and the reader sign-up sends one.
// Whitespace inside a part is left alone — "Həsən oğlu" is one given name with
// a space in it, not an error to normalise away.
func ComposeName(given, surname string) (string, string) {
	given = strings.TrimSpace(given)
	surname = strings.TrimSpace(surname)
	if surname == "" {
		return given, ""
	}
	if given == "" {
		return surname, surname
	}
	return given + " " + surname, surname
}

// GivenName is ComposeName read backwards: the display name with its trailing
// surname removed, which is what an edit form puts in its first box.
func GivenName(name, surname string) string {
	name = strings.TrimSpace(name)
	surname = strings.TrimSpace(surname)
	if surname == "" || name == surname {
		return name
	}
	if strings.HasSuffix(name, " "+surname) {
		return strings.TrimSpace(strings.TrimSuffix(name, " "+surname))
	}
	return name
}

// OrderBySurname is the ORDER BY for a list of people.
//
// Rows whose Surname was never filled in sort by their whole name, which is
// the only sensible thing to do with them: it is at least stable. Mixed
// ordering is the honest consequence of a column that is allowed to be empty,
// and cmd/namesplit is how it stops being.
//
// A constant, never a format string, so nothing from a request can reach it.
const OrderBySurname = `COALESCE(NULLIF(surname, ''), name), name`

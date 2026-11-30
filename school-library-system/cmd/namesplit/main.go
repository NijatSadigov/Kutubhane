// Command namesplit fills in the Surname column for people who were created
// before it existed.
//
// Surname is the family-name part of a person's display name, used for sorting
// and formal listings. Name itself is the full display name and this command
// never touches it — see the contract at the top of models/user.go. So the
// worst a wrong guess here can do is put somebody in the wrong place in an
// alphabetical list, which is visible and correctable, rather than change the
// name the school sees.
//
// The guess is the last whitespace-separated word of the name. For two-word
// names that is almost always right. For three or more it is a guess worth
// looking at, because "Nicat Sadıqov oğlu" ends in a patronymic particle and
// "Leyla Əliyeva Həsənli" could be either — so those are printed in a separate
// block and are NOT written unless you ask for them by name.
//
// Usage:
//
//	go run ./cmd/namesplit                 # propose, change nothing
//	go run ./cmd/namesplit -apply          # write the unambiguous ones
//	go run ./cmd/namesplit -apply -all     # write the ambiguous ones too
//	go run ./cmd/namesplit -apply -only librarians,managers
//
// It is safe to run twice: a row that already has a Surname is skipped, so an
// entry corrected by hand afterwards is never overwritten.
//
// On the deployment, through the container:
//
//	docker compose exec app ./namesplit
package main

import (
	"flag"
	"fmt"
	"os"
	"strings"

	"school-library-system/database"
)

// Each table holding people, with the column that identifies a row. Students
// and staff are separate tables with the same two name columns, so the work is
// one loop over a table rather than four near-identical blocks.
type table struct {
	name string
	key  string // the primary-key column, for the UPDATE
}

var tables = []table{
	{"librarians", "user_id"},
	{"managers", "user_id"},
	{"teachers", "user_id"},
	{"students", "user_id"},
	{"users", "id"}, // platform admins, who have no profile row
}

type person struct {
	ID   uint
	Name string
}

func main() {
	apply := flag.Bool("apply", false, "write the changes; without it nothing is modified")
	all := flag.Bool("all", false, "with -apply, also write the names this command is unsure about")
	only := flag.String("only", "", "comma-separated tables to touch (default: all of them)")
	flag.Parse()

	wanted := map[string]bool{}
	for _, t := range strings.Split(*only, ",") {
		if t = strings.TrimSpace(t); t != "" {
			wanted[t] = true
		}
	}

	database.Connect()

	totalPlain, totalUnsure, totalWritten := 0, 0, 0

	for _, tb := range tables {
		if len(wanted) > 0 && !wanted[tb.name] {
			continue
		}

		var people []person
		// Only rows that have a name and no surname. A row somebody has
		// already corrected is left exactly as it is.
		if err := database.DB.
			Table(tb.name).
			Select(tb.key + " as id, name").
			Where("COALESCE(name, '') <> '' AND COALESCE(surname, '') = ''").
			Order(tb.key).
			Scan(&people).Error; err != nil {
			fmt.Fprintf(os.Stderr, "could not read %s: %v\n", tb.name, err)
			os.Exit(1)
		}
		if len(people) == 0 {
			continue
		}

		plain, unsure := [][2]string{}, [][2]string{}
		for _, p := range people {
			parts := strings.Fields(p.Name)
			if len(parts) < 2 {
				// A single word is a given name with no surname in it. There
				// is nothing to split and nothing to guess.
				continue
			}
			row := [2]string{fmt.Sprint(p.ID), parts[len(parts)-1]}
			if len(parts) == 2 {
				plain = append(plain, row)
			} else {
				unsure = append(unsure, row)
			}
		}

		if len(plain) == 0 && len(unsure) == 0 {
			continue
		}

		fmt.Printf("\n%s\n%s\n", tb.name, strings.Repeat("-", len(tb.name)))
		for _, p := range people {
			parts := strings.Fields(p.Name)
			if len(parts) < 2 {
				continue
			}
			mark := " "
			if len(parts) > 2 {
				mark = "?"
			}
			fmt.Printf(" %s %-6s %-32s -> %s\n", mark, fmt.Sprint(p.ID), p.Name, parts[len(parts)-1])
		}
		totalPlain += len(plain)
		totalUnsure += len(unsure)

		if !*apply {
			continue
		}

		writing := plain
		if *all {
			writing = append(append([][2]string{}, plain...), unsure...)
		}
		for _, row := range writing {
			// Surname only. Name is not in the SET list, by design.
			if err := database.DB.
				Exec("UPDATE "+tb.name+" SET surname = ? WHERE "+tb.key+" = ?", row[1], row[0]).
				Error; err != nil {
				fmt.Fprintf(os.Stderr, "could not update %s %s: %v\n", tb.name, row[0], err)
				os.Exit(1)
			}
			totalWritten++
		}
	}

	fmt.Println()
	switch {
	case totalPlain == 0 && totalUnsure == 0:
		fmt.Println("Nothing to do: every name either has a surname already or is a single word.")
	case !*apply:
		fmt.Printf("%d clear, %d marked ? (three or more words).\n", totalPlain, totalUnsure)
		fmt.Println("Nothing was changed. Re-run with -apply to write the clear ones,")
		fmt.Println("or -apply -all to write the marked ones too.")
	case *all:
		fmt.Printf("Wrote %d surnames, including the %d marked ?. Check those in the console.\n",
			totalWritten, totalUnsure)
	default:
		fmt.Printf("Wrote %d surnames. %d marked ? were left alone;\n", totalWritten, totalUnsure)
		fmt.Println("set those on the person's row in the console, or re-run with -all.")
	}
}

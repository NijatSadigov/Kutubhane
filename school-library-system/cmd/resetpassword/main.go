// Command resetpassword sets a new password for an existing account.
//
// It exists because nothing else in this product can. There is no
// forgot-password flow, and PUT /api/profile requires the current password, so
// a librarian who has forgotten hers cannot be helped by anyone — not a school
// administrator, not a platform admin. Before this command the only remedy was
// a hand-written UPDATE with a bcrypt hash generated somewhere else, which is
// both tedious and the sort of step people shorten by reusing a password.
//
// Usage:
//
//	go run ./cmd/resetpassword -email someone@school.az
//	go run ./cmd/resetpassword -email someone@school.az -password '...'
//
// Without -password it generates one and prints it once. Hand it over, and
// tell them to change it in Profil after signing in — this command cannot
// force that, and pretending otherwise would be worse than saying so.
//
// On the deployment, through the container:
//
//	docker compose exec app ./resetpassword -email someone@school.az
//
// It refuses an address that does not exist rather than creating it. Creating
// an account is cmd/createadmin's job for a platform admin and the console's
// for everyone else, and a typo here would otherwise mint a login nobody
// expected.
package main

import (
	"crypto/rand"
	"encoding/base64"
	"flag"
	"fmt"
	"os"
	"strings"

	"school-library-system/database"
	"school-library-system/models"

	"golang.org/x/crypto/bcrypt"
)

func main() {
	email := flag.String("email", "", "the account's e-mail; this is their login")
	password := flag.String("password", "", "the new password; generated and printed if omitted")
	flag.Parse()

	addr := strings.ToLower(strings.TrimSpace(*email))
	if addr == "" {
		fmt.Fprintln(os.Stderr, "-email is required")
		flag.Usage()
		os.Exit(2)
	}

	database.Connect()

	// Matched case-insensitively. Every handler that creates an account lowers
	// the address first, but createadmin does not, and an admin created before
	// that was noticed may be stored with a capital letter. Refusing to find
	// them would be the least helpful possible behaviour for a recovery tool.
	var user models.User
	if err := database.DB.Where("lower(email) = ?", addr).First(&user).Error; err != nil {
		fmt.Fprintf(os.Stderr, "no account with the e-mail %s. Nothing changed.\n", addr)
		os.Exit(1)
	}

	pw := *password
	generated := false
	if pw == "" {
		pw = generatePassword()
		generated = true
	} else if len(pw) < 8 {
		// The same floor the console's staff form holds to. A recovery path
		// that accepts a weaker password than the creation path is how the
		// weak passwords get in.
		fmt.Fprintln(os.Stderr, "the password must be at least 8 characters")
		os.Exit(2)
	}

	// Cost 14, the same as every other account in this system — a login that
	// is cheaper to crack than the others is the one that gets cracked.
	hash, err := bcrypt.GenerateFromPassword([]byte(pw), 14)
	if err != nil {
		fmt.Fprintln(os.Stderr, "could not hash the password:", err)
		os.Exit(1)
	}

	// Only the one column. A Save() would write the whole row back, and this
	// command has no business touching a role or an e-mail address.
	if err := database.DB.Model(&models.User{}).Where("id = ?", user.ID).
		Update("password", hash).Error; err != nil {
		fmt.Fprintln(os.Stderr, "could not save the new password:", err)
		os.Exit(1)
	}

	fmt.Printf("reset the password for %s (%s%s)\n", user.Email, user.Role, describe(user))
	if generated {
		fmt.Printf("password: %s\n", pw)
		fmt.Println("This is the only time it is shown.")
	}
	fmt.Println("Tell them to change it under Profil after they sign in.")
}

// describe names the person behind the login, so a mistyped address that
// happens to exist is caught by the person reading the output rather than by
// the person who later cannot sign in.
//
// The name is on the profile row, which is a different table per role; a
// platform admin has no profile row at all and carries their name on the user.
func describe(u models.User) string {
	var name string
	switch u.Role {
	case "librarian":
		var p models.Librarian
		if database.DB.Where("user_id = ?", u.ID).First(&p).Error == nil {
			name = p.Name
		}
	case "manager":
		var p models.Manager
		if database.DB.Where("user_id = ?", u.ID).First(&p).Error == nil {
			name = p.Name
		}
	case "teacher":
		var p models.Teacher
		if database.DB.Where("user_id = ?", u.ID).First(&p).Error == nil {
			name = p.Name
		}
	case "student":
		var p models.Student
		if database.DB.Where("user_id = ?", u.ID).First(&p).Error == nil {
			name = p.Name
		}
	default:
		name = u.Name
	}
	if strings.TrimSpace(name) == "" {
		return ""
	}
	return ", " + name
}

// generatePassword returns 24 random characters, as createadmin does. Long
// enough that nobody will try to remember it, which is the point: it is meant
// to be pasted once and replaced.
func generatePassword() string {
	b := make([]byte, 18)
	if _, err := rand.Read(b); err != nil {
		fmt.Fprintln(os.Stderr, "could not read random bytes:", err)
		os.Exit(1)
	}
	return base64.RawURLEncoding.EncodeToString(b)
}

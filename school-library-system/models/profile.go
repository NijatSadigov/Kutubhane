package models

import "time"

// ProfileSettings is how a reader has chosen to present themselves, and who
// they have agreed may look.
//
// One row a user, created on first read with the defaults below, so a reader
// who has never opened the customise screen still has a well-defined profile
// and nothing has to cope with the row being absent.
//
// Nothing here is free text from the client. The colour and the banner are
// keys into tables the server owns (AvatarColors, Banners), the visibility is
// one of three constants, and the photo URL is only ever written by the upload
// handler. A client that sends "#000000" or "../../etc" gets the default.
type ProfileSettings struct {
	// autoIncrement:false because this is the user's id, not a new one. A
	// plain primaryKey tag makes GORM declare it serial, which quietly turns
	// a Create with no UserID into a settings row belonging to nobody.
	UserID uint `json:"user_id" gorm:"primaryKey;autoIncrement:false"`

	// How the avatar looks. The colour is used for the initials, and goes on
	// being used while a photo is waiting to be checked.
	AvatarColor string `json:"avatar_color" gorm:"default:navy"`
	BannerKey   string `json:"banner_key" gorm:"default:shelf"`

	// The photo and where it has got to. PhotoURL holds the uploaded file
	// whatever the status: a rejected photo stays on disk until the reader
	// replaces it or goes back to initials, so they can see what was turned
	// down. Who may see it is decided by the status, never by the URL being
	// set — see PhotoVisibleTo.
	PhotoURL    string     `json:"photo_url"`
	PhotoStatus string     `json:"photo_status" gorm:"default:NONE;index"`
	PhotoReason string     `json:"photo_reason"` // why it was turned down, shown to the reader
	PhotoAt     *time.Time `json:"photo_at"`     // when it was uploaded, for "usually one working day"

	// Who may open this profile at all.
	Visibility string `json:"visibility" gorm:"default:CLASS"`

	// What a permitted visitor then sees. Finished books are off by default:
	// a reader should choose to publish a list of everything they have read,
	// not discover that it was public all along.
	ShowReading   bool `json:"show_reading" gorm:"default:true"`
	ShowFavorites bool `json:"show_favorites" gorm:"default:true"`
	ShowReviews   bool `json:"show_reviews" gorm:"default:true"`
	ShowWant      bool `json:"show_want" gorm:"default:true"`
	ShowFinished  bool `json:"show_finished" gorm:"default:false"`

	CreatedAt time.Time `json:"created_at"`
	UpdatedAt time.Time `json:"updated_at"`
}

// Where a photo has got to.
//
// PENDING is shown to the reader themselves and to the librarian who has to
// decide about it, and to nobody else: a classmate sees initials until a
// photo is approved. That is the whole reason the status exists.
const (
	PhotoNone     = "NONE"
	PhotoPending  = "PENDING"
	PhotoApproved = "APPROVED"
	PhotoRejected = "REJECTED"
)

// Who may open a reader's profile. Staff are not listed: a teacher and a
// librarian always may, because that is part of their job, and no setting
// here changes it. Nothing is ever visible outside the school.
const (
	VisibilityPrivate = "PRIVATE" // no other pupil; reviews still carry their name
	VisibilityClass   = "CLASS"   // the default: their class group
	VisibilitySchool  = "SCHOOL"  // every pupil in their school
)

// AvatarColors are the six the customise screen offers. The key is stored;
// the hex is served alongside so one table defines both ends.
var AvatarColors = map[string]string{
	"navy":      "#0E3159",
	"teal":      "#397D7D",
	"brick":     "#7C2D12",
	"violet":    "#312E81",
	"forest":    "#14532D",
	"raspberry": "#9D174D",
}

// Banner is one of the preset backdrops. There is no upload: a banner is
// chosen from this list, and two of them are earned rather than chosen.
type Banner struct {
	Key   string `json:"key"`
	BG    string `json:"bg"`
	C1    string `json:"c1"`
	C2    string `json:"c2"`
	Badge string `json:"badge,omitempty"` // badge code that unlocks it, if any
}

var Banners = []Banner{
	{Key: "shelf", BG: "#DCECEC", C1: "#0E3159", C2: "#397D7D"},
	{Key: "quiet", BG: "#F1F5F9", C1: "#CBD5E1", C2: "#94A3B8"},
	{Key: "night", BG: "#0E3159", C1: "#7FC8C8", C2: "#AFD4D4"},
	{Key: "fantasy", BG: "#EDE9FE", C1: "#7C3AED", C2: "#5B21B6"},
	{Key: "classics", BG: "#FFE4E6", C1: "#BE123C", C2: "#9F1239"},
	{Key: "nature", BG: "#DCFCE7", C1: "#16A34A", C2: "#166534"},
	// Earned, not chosen: Streak Master and Challenge Champion, by their
	// codes in database/badges.go.
	{Key: "history", BG: "#FEF3C7", C1: "#D97706", C2: "#92400E", Badge: "streak30"},
	{Key: "champion", BG: "#FFEDD5", C1: "#EA580C", C2: "#9A3412", Badge: "champ"},
}

// BannerByKey finds a banner, and says whether the key was one at all.
func BannerByKey(key string) (Banner, bool) {
	for _, b := range Banners {
		if b.Key == key {
			return b, true
		}
	}
	return Banner{}, false
}

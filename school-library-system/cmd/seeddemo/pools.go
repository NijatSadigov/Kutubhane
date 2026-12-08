package main

// The words the demo is made of.
//
// Kept in their own file, and written as Go source rather than assembled in a
// shell, because every string here is Azerbaijani: a heredoc or a psql -c on
// the way in is how "Ə" becomes "ə" and nobody notices until it is on a
// projector.
//
// Names are drawn from these pools deterministically — index, not rand without
// a seed — so two runs of the seeder produce the same school. A demo that
// looks different every time it is rebuilt cannot be rehearsed against.

// Azerbaijani surnames in their masculine form. The feminine form adds "a",
// which is what surnameFor does; storing both would be two lists to keep in
// step.
var surnameStems = []string{
	"Məmmədov", "Əliyev", "Hüseynov", "Quliyev", "Həsənov",
	"İsmayılov", "Rəhimov", "Kərimov", "Abbasov", "Nəbiyev",
	"Süleymanov", "Mustafayev", "Cəfərov", "Babayev", "Sadıqov",
	"Vəliyev", "Əhmədov", "Nəsirov", "Orucov", "Qasımov",
	"Şirinov", "Tağıyev", "Yusifov", "Zeynalov", "Mirzəyev",
	"Əsgərov", "Bayramov", "Dadaşov", "Eminov", "Fərəcov",
}

var boyNames = []string{
	"Elvin", "Rəşad", "Tural", "Kənan", "Orxan", "Murad", "Nicat",
	"Ayxan", "Rauf", "Samir", "Emil", "Fərid", "Hüseyn", "Ramil",
	"Toğrul", "Cavid", "Eldar", "Vüqar", "Zaur", "Araz", "Mahir",
	"Nurlan", "Səbuhi", "Ülvi", "İlkin", "Bəhruz", "Cəlal", "Şahin",
	"Tunar", "Rəvan", "Elçin", "Kamran", "Anar", "Ceyhun", "Ruslan",
}

var girlNames = []string{
	"Leyla", "Nərmin", "Aysu", "Günel", "Zəhra", "Nazrin", "Aylin",
	"Şəbnəm", "Ülkər", "Fidan", "Sevinc", "Nigar", "Lalə", "Aytən",
	"Gülnar", "Mələk", "Xədicə", "Aysel", "Türkan", "Zeynəb", "Arzu",
	"Günay", "İnci", "Mehriban", "Səadət", "Aynur", "Pərvanə", "Röya",
	"Nuranə", "Şəfa", "Əsmər", "Gülay", "Ayan", "Validə", "Könül",
}

// The curriculum. School-scoped, so one list for every branch.
var subjectNames = []string{
	"Azərbaycan dili",
	"Ədəbiyyat",
	"Riyaziyyat",
	"İngilis dili",
	"Fizika",
	"Kimya",
	"Biologiya",
	"Tarix",
	"Coğrafiya",
	"İnformatika",
}

// What a copy's condition can be. The branch has none at all before the
// seeder runs, and the catalogue screen's condition column is blank without
// them.
var conditionNames = []string{"Yeni", "Yaxşı", "Köhnə", "Zədəli"}

// The teachers. Each takes the subject named here; which classes they take is
// worked out from the grades they teach, in people.go.
var demoTeachers = []struct {
	Given, Surname, Subject string
	Grades                  []int
}{
	{"Sevda", "Əliyeva", "Ədəbiyyat", []int{5, 6, 7}},
	{"Elnur", "Məmmədov", "Riyaziyyat", []int{5, 6, 8}},
	{"Günel", "Hüseynova", "İngilis dili", []int{7, 8, 9}},
	{"Rəşad", "Quliyev", "Fizika", []int{9, 10, 11}},
	{"Nailə", "Kərimova", "Biologiya", []int{6, 7, 10}},
	{"Orxan", "İsmayılov", "Tarix", []int{8, 9, 11}},
	{"Lalə", "Babayeva", "Azərbaycan dili", []int{5, 9, 10}},
	{"Vüqar", "Sadıqov", "İnformatika", []int{10, 11}},
}

// Reviews. Written to fit any book, because the catalogue they are attached to
// comes from a spreadsheet the seeder has never seen — a review naming a plot
// would be wrong the moment the book list changes.
//
// Ratings run 3 to 5 with one 2: a catalogue where every book is five stars
// reads as fake, and the reader app's rating line has nothing to show.
var reviewTexts = []struct {
	Rating float64
	Text   string
}{
	{5, "Çoxdan belə bir kitab oxumamışdım. Dili axıcıdır, bir gecədə bitirdim və sonunu uzun müddət düşündüm."},
	{5, "Müəllimimiz tövsiyə etmişdi, çox sağ olsun. Qəhrəmanların yerinə özümü qoya bildim."},
	{4, "Əvvəli bir az ağır gəldi, amma ortadan sonra buraxa bilmədim. Sinif yoldaşlarıma da məsləhət verirəm."},
	{4, "Maraqlı idi. Bəzi hissələri iki dəfə oxudum, çünki birinci dəfə tam anlamadım."},
	{5, "Kitabxanadan götürdüyüm ən yaxşı kitab. Davamı olsaydı, onu da oxuyardım."},
	{3, "Pis deyil, amma gözlədiyimdən qısa idi. Mövzu daha geniş açıla bilərdi."},
	{4, "Dil bir qədər köhnədir, buna görə lüğətə baxmalı oldum. Yenə də dəyərdi."},
	{5, "Hər səhifəsində altından xətt çəkdiyim bir cümlə var idi. Təkrar oxuyacağam."},
	{4, "Mövzusu bizim dərslərdə keçdiyimizlə üst-üstə düşdü, ona görə daha asan gəldi."},
	{3, "Ortalarda bir az yavaşıyır, sonu isə yaxşıdır. Səbirli olmaq lazımdır."},
	{5, "Anama da oxutdurdum, o da bəyəndi. Bizim kitabxanada daha çox nüsxəsi olmalıdır."},
	{4, "Qapağı məni aldatdı, içi qapağından qat-qat yaxşıdır."},
	{2, "Mənim üçün çətin oldu, yarısında qoydum. Bəlkə bir-iki ildən sonra yenidən cəhd edərəm."},
	{5, "Oxuduqca qeyd apardım. İmtahana hazırlaşarkən də işimə yaradı."},
	{4, "Sakit bir kitabdır, səs-küysüz. Axşamlar oxumaq üçün çox uyğundur."},
}

// A reader's own notes on a loan in progress, for the reading diary.
var diaryNotes = []string{
	"Birinci fəsli bitirdim. Hələ kimin kim olduğunu qarışdırıram.",
	"Bu gün avtobusda oxudum, dayanacağımı keçdim.",
	"Burada hadisələr sürətlənir, daha maraqlı olur.",
	"Bəyəndiyim bir cümləni dəftərimə yazdım.",
	"Yarısını keçdim. Sonunu təxmin etməyə çalışıram.",
	"Bu axşam çox oxudum, gözlərim yoruldu.",
	"Bir neçə söz tapdım, lüğətdə axtaracağam.",
	"Az qalıb, sabah bitirəcəyəm.",
}

// Replies under a review. The first few are readers; the last is the library,
// which is what the Moderator badge in the design is for.
var reviewReplies = []string{
	"Mən də bu kitabı oxudum, tam razıyam.",
	"Hansı hissəsi sənə ən çox təsir etdi?",
	"Məsləhətinə görə sağ ol, növbəyə yazıldım.",
	"Rəyiniz üçün təşəkkür edirik. Bu kitabın daha iki nüsxəsini sifariş etdik.",
}

// Books a reader asked for and the library does not hold. The free-text
// request screen is empty without them.
var wantedBooks = []struct {
	Title, Author, Note string
}{
	{"Sehrli Dünya", "Nəriman Həsənzadə", "Kiçik qardaşım üçün axtarıram, kitabxanada tapa bilmədim."},
	{"Yaşıl Planet", "Elçin Hüseynbəyli", "Ekologiya layihəmiz üçün lazımdır."},
	{"Riyaziyyat Olimpiada Məsələləri", "", "Olimpiadaya hazırlaşıram, bu kitabdan bir nüsxə olsa çox yaxşı olardı."},
}

// Dərslik titles, by grade. Quantities are per class set, so the numbers are
// in the twenties rather than the twos.
var textbookTitles = []struct {
	Subject string
	Grade   int
	Title   string
}{
	{"Azərbaycan dili", 5, "Azərbaycan dili 5"},
	{"Riyaziyyat", 5, "Riyaziyyat 5"},
	{"Ədəbiyyat", 5, "Ədəbiyyat 5"},
	{"İngilis dili", 5, "English 5"},
	{"Azərbaycan dili", 6, "Azərbaycan dili 6"},
	{"Riyaziyyat", 6, "Riyaziyyat 6"},
	{"Biologiya", 6, "Biologiya 6"},
	{"Riyaziyyat", 7, "Riyaziyyat 7"},
	{"Ədəbiyyat", 7, "Ədəbiyyat 7"},
	{"Coğrafiya", 7, "Coğrafiya 7"},
	{"Fizika", 8, "Fizika 8"},
	{"Riyaziyyat", 8, "Riyaziyyat 8"},
	{"Tarix", 8, "Azərbaycan tarixi 8"},
	{"Kimya", 9, "Kimya 9"},
	{"Fizika", 9, "Fizika 9"},
	{"Azərbaycan dili", 9, "Azərbaycan dili 9"},
	{"Fizika", 10, "Fizika 10"},
	{"İnformatika", 10, "İnformatika 10"},
	{"Biologiya", 10, "Biologiya 10"},
	{"Tarix", 11, "Azərbaycan tarixi 11"},
	{"İnformatika", 11, "İnformatika 11"},
	{"Fizika", 11, "Fizika 11"},
}

// The publishers a school's textbooks actually come from.
var textbookPublishers = []string{"Bakınəşr", "Təhsil", "Şərq-Qərb", "Altun Kitab", "Radius"}

// What a teacher writes on a dərslik request, and what the desk writes back.
var requestNotes = []struct {
	Teacher, Desk string
}{
	{"Dərs ilinin başlanğıcı üçün sinfin tam dəsti lazımdır.", "Hazırdır, cümə gününə qədər götürə bilərsiniz."},
	{"Sinfə iki yeni şagird gəldi, əlavə nüsxə xahiş edirəm.", "İki nüsxə ayrıldı."},
	{"Bir kitabın cildi qopub, dəyişdirmək istəyirəm.", ""},
	{"Növbəti yarımil üçün əvvəlcədən sifariş edirəm.", ""},
}

// The school's projects. One of each kind the model names, at a different
// point in its life, because a Layihələr screen showing three identical
// active campaigns demonstrates nothing about the lifecycle.
//
// The campaign is the one with a reading list, so it is also the challenge
// readers see under Müsabiqələr.
var demoProjects = []struct {
	Kind, Status, Title, Description, GoalUnit string
	GoalTarget                                 int
	Classes                                    bool // audience is named classes rather than the school
	Reading                                    bool // has a reading list, so runs as a challenge
}{
	{
		Kind: "CAMPAIGN", Status: "ACTIVE",
		Title:       "Qış oxu marafonu",
		Description: "Yarımil tətilinə qədər sinif-sinif oxuyuruq. Hər bitirilən kitab sinfin hesabına yazılır, ayın sonunda isə ən çox oxuyan sinfə kitabxanadan hədiyyə var.",
		GoalTarget:  400, GoalUnit: "kitab",
		Classes: true, Reading: true,
	},
	{
		Kind: "BOOK_DRIVE", Status: "DONE",
		Title:       "Kitab bağışı həftəsi",
		Description: "Evdə oxunub bir kənara qoyulmuş kitabları məktəb kitabxanasına gətiririk. Yığılanlar kitabxananın fonduna əlavə olunur, təkrar nüsxələr isə qonşu məktəbə verilir.",
		GoalTarget:  500, GoalUnit: "kitab",
	},
	{
		Kind: "EVENT", Status: "PLANNED",
		Title:       "Yazıçı ilə görüş",
		Description: "Yaz semestrində məktəbimizə bir yazıçı dəvət edirik: söhbət, sual-cavab və kitab imzalanması. Tarix dəqiqləşdirilir.",
	},
}

// What the library wrote in a project's log as it ran. The amount is what the
// entry contributed towards the goal; a plain note contributes nothing.
var projectUpdates = []struct {
	Body   string
	Amount int
}{
	{"Həftənin ilk günü: siniflərə elan edildi, qutular dəhlizə qoyuldu.", 0},
	{"Birinci yığım. Kitabların çoxu yaxşı vəziyyətdədir.", 128},
	{"İkinci yığım — valideynlər də qoşuldu.", 164},
	{"Üçüncü yığım. İki qutu təkrar nüsxə ayrıldı.", 143},
	{"Yekun: hədəfi keçdik. Kitablar kataloqa salınır.", 97},
}

// Movement notes. A loss is accounted for by naming the child, which is how
// schools actually do it; see the comment at the top of models/derslik.go.
var movementNotes = []string{
	"Dərs ilinin əvvəlində sinfə verildi.",
	"Bir nüsxə itirilib — şagirdin valideyni ilə danışılıb.",
	"İki nüsxənin cildi zədələnib, təmirə göndərilir.",
	"Yarımil sonunda geri qaytarıldı.",
}

// The two accounts the desk itself is run from.
//
// Their addresses are their jobs rather than their names, which is the
// opposite of how a teacher's address is built. These are the accounts a
// presentation is driven from, typed into a login box in front of a room, and
// "kitabxanaci@" is rememberable in a way that a name folded to ASCII is not.
// The names behind them are still real people's names, so the screens show a
// librarian rather than a job title.
var demoStaff = []struct {
	Local, Given, Surname, Role, Label string
}{
	{"kitabxanaci", "Könül", "Rəhimova", "librarian", "kitabxanaçı"},
	{"mudir", "Fərid", "Nəcəfov", "manager", "məktəb rəhbəri"},
}

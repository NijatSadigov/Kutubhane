package database

import (
	"gorm.io/gorm"

	"school-library-system/models"
)

// Both of these come in two forms. The plain one writes through the package's
// own connection, which is what the handlers want: a branch is created and
// seeded in the same request and there is no transaction to join.
//
// The ...Tx form takes the transaction to write in. A caller that is already
// inside one and uses the plain form writes outside it, which is invisible
// until something rolls back and the rows it made are still there —
// cmd/seeddemo's dry run is exactly that shape.
func SeedDefaultStatusesForBranch(branchID uint) {
	SeedDefaultStatusesForBranchTx(DB, branchID)
}

func SeedDefaultStatusesForBranchTx(tx *gorm.DB, branchID uint) {
	// Check if this branch already has statuses (to prevent duplicates)
	var count int64
	tx.Model(&models.CopyStatus{}).Where("branch_id = ?", branchID).Count(&count)
	if count > 0 {
		return // Already seeded!
	}

	// The labels come from one table shared with the rename migration, so a new
	// branch is seeded in Azerbaijani and an old one is corrected to the same
	// words. Code is the key throughout; Name is only what people read.
	for _, n := range copyStatusNames {
		tx.Create(&models.CopyStatus{BranchID: branchID, Name: n.azerbaijani, Code: n.code})
	}
	for _, n := range loanStatusNames {
		tx.Create(&models.LoanStatus{BranchID: branchID, Name: n.azerbaijani, Code: n.code})
	}
	for _, n := range reservationStatusNames {
		tx.Create(&models.ReservationStatus{BranchID: branchID, Name: n.azerbaijani, Code: n.code})
	}
}

// EnsureExpiredReservationStatus backfills the EXPIRED reservation status for a
// branch seeded before that status existed. Idempotent.
func EnsureExpiredReservationStatus(branchID uint) {
	EnsureExpiredReservationStatusTx(DB, branchID)
}

func EnsureExpiredReservationStatusTx(tx *gorm.DB, branchID uint) {
	var c int64
	tx.Model(&models.ReservationStatus{}).Where("branch_id = ? AND code = 'EXPIRED'", branchID).Count(&c)
	if c == 0 {
		tx.Create(&models.ReservationStatus{
			BranchID: branchID,
			Name:     azerbaijaniFor(reservationStatusNames, "EXPIRED"),
			Code:     "EXPIRED",
		})
	}
}

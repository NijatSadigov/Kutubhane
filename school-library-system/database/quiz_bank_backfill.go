package database

import "log"

// BackfillQuizBank gives every quiz question written before the bank existed
// the school it belongs to, taken from the challenge it was written for.
//
// Until now a question was keyed on (challenge, edition), and its school was
// only reachable through the challenge. The pool is now (school, edition), so a
// question with no school would be asked of nobody — a quiz that worked
// yesterday would vanish from every running challenge on the next boot.
//
// Two challenges in one school that both had questions on the same book now
// share one pool. That is the point of the change, not a side effect.
//
// Idempotent: only rows still without a school are touched, so it is safe on every
// boot. A row whose challenge is gone stays at 0 and is asked of nobody, which
// is what happened to it before as well.
func BackfillQuizBank() {
	res := DB.Exec(`
		UPDATE quiz_questions
		   SET school_id = challenges.school_id
		  FROM challenges
		 WHERE quiz_questions.challenge_id = challenges.id
		   AND COALESCE(quiz_questions.school_id, 0) = 0`)
	if res.Error != nil {
		log.Printf("[quiz] WARNING: could not give quiz questions their school (%v). Questions written before the bank will not be asked until this succeeds.", res.Error)
		return
	}
	if res.RowsAffected > 0 {
		log.Printf("[quiz] moved %d quiz questions into their school's bank", res.RowsAffected)
	}
}

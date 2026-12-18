package bookings

import (
	"context"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

// BuyNaive sells the next seat by reading the counter, then writing it back one higher. Two buyers
// who read the same value both get the same seat. It's here to show the oversell: don't copy it.
func BuyNaive(ctx context.Context, db *pgxpool.Pool, showID, buyerID int64) (Ticket, error) {
	t := Ticket{ShowID: showID, BuyerID: buyerID}
	err := pgx.BeginFunc(ctx, db, func(tx pgx.Tx) error {
		var sold, capacity int
		err := tx.QueryRow(ctx, `SELECT sold, capacity FROM shows WHERE id = $1`, showID).Scan(&sold, &capacity)
		if err != nil {
			return err
		}
		if sold >= capacity {
			return ErrSoldOut
		}
		t.SeatNo = sold + 1
		testHook("chose")
		if _, err := tx.Exec(ctx, `UPDATE shows SET sold = $2 WHERE id = $1`, showID, t.SeatNo); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `
			INSERT INTO tickets (show_id, seat_no, buyer_id) VALUES ($1, $2, $3) RETURNING id`,
			showID, t.SeatNo, buyerID).Scan(&t.ID)
	})
	if err != nil {
		return Ticket{}, err
	}
	return t, nil
}

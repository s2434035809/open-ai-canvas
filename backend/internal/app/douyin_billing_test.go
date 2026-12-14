package app

import (
	"errors"
	"testing"
	"yingce/backend/internal/model"
)

func TestDouyinPaidAnalysis(t *testing.T) {
	s, db, _, _ := creationTestService(t)
	calls := 0
	ok := func() (any, error) { calls++; return "report", nil }
	check := func(want int64) {
		t.Helper()
		a, e := s.repo.CreditAccount("user")
		if e != nil || a.AvailableMicrocredits != want || a.ReservedMicrocredits != 0 {
			t.Fatalf("want %d got %+v %v", want, a, e)
		}
	}
	if _, e := s.billHotAnalysis("user", "low-funds", ok); e == nil || calls != 0 {
		t.Fatal("insufficient funds")
	}
	check(10000)
	if e := db.Model(&model.CreditAccount{}).Where("user_id=?", "user").Update("available_microcredits", 3*CreditScale).Error; e != nil {
		t.Fatal(e)
	}
	if _, e := s.billHotAnalysis("user", "paid-once", ok); e != nil {
		t.Fatal(e)
	}
	if _, e := s.billHotAnalysis("user", "paid-once", ok); e == nil || calls != 1 {
		t.Fatal("duplicate")
	}
	check(2500000)
	if _, e := s.billHotAnalysis("user", "failed-call", func() (any, error) { return nil, errors.New("upstream") }); e == nil {
		t.Fatal("failed")
	}
	check(2500000)
	var n int64
	var net int64
	if err := db.Model(&model.CreditLedgerEntry{}).Where("user_id=? AND scene = ?", "user", sceneHotAnalysis).Select("SUM(available_delta_microcredits)").Scan(&net).Error; err != nil || net != -500000 {
		t.Fatal(net, err)
	}
	if err := db.Model(&model.BillingOrder{}).Where("scene = ? AND status=?", sceneHotAnalysis, model.BillingStatusSettled).Count(&n).Error; err != nil || n != 1 {
		t.Fatal(n, err)
	}
}

package repository

import (
	"errors"
	"testing"
	"time"

	"yingce/backend/internal/model"
)

func TestCreatePaymentOrderWithLimitEnforcesActiveCapAndIdempotency(t *testing.T) {
	db := openPaymentTestDB(t)
	repo := New(db)
	product := model.TopupProduct{ID: "p-limit", Name: "积分包", AmountFen: 100, CreditsMicrocredits: 100_000_000, Enabled: true}
	if err := db.Create(&product).Error; err != nil {
		t.Fatal(err)
	}
	for i := 0; i < 2; i++ {
		order := paymentLimitTestOrder("cap-"+string(rune('a'+i)), product.ID)
		if _, created, err := repo.CreatePaymentOrderWithLimit(order, 2); err != nil || !created {
			t.Fatalf("order %d created=%v err=%v", i, created, err)
		}
	}
	if _, _, err := repo.CreatePaymentOrderWithLimit(paymentLimitTestOrder("cap-c", product.ID), 2); !errors.Is(err, ErrTooManyActivePaymentOrders) {
		t.Fatalf("expected ErrTooManyActivePaymentOrders, got %v", err)
	}
	// 相同幂等键重试不受活动订单上限拦截。
	retry := paymentLimitTestOrder("cap-retry", product.ID)
	retry.IdempotencyKey = "idem-cap-a"
	existing, created, err := repo.CreatePaymentOrderWithLimit(retry, 2)
	if err != nil || created || existing.ID != "cap-a" {
		t.Fatalf("idempotent retry = %#v created=%v err=%v", existing, created, err)
	}
}

func TestCompletePaymentOrderOnClosedOrderReclaimsStockOrMarksReviewRequired(t *testing.T) {
	db := openPaymentTestDB(t)
	repo := New(db)
	product := model.TopupProduct{
		ID: "inv-1", Name: "限量包", AmountFen: 100, CreditsMicrocredits: 100_000_000,
		Enabled: true, SaleStrategy: model.TopupSaleStrategyInventory, StockTotal: 1, StockRemaining: 1,
	}
	if err := db.Create(&product).Error; err != nil {
		t.Fatal(err)
	}
	order1 := paymentLimitTestOrder("inv-order-1", product.ID)
	if _, created, err := repo.CreatePaymentOrderWithLimit(order1, 5); err != nil || !created {
		t.Fatalf("order1 created=%v err=%v", created, err)
	}
	if err := repo.MarkPaymentOrderClosed(order1.ID, "LOCAL_EXPIRED"); err != nil {
		t.Fatal(err)
	}
	// 另一笔订单已占走释放出的唯一库存。
	order2 := paymentLimitTestOrder("inv-order-2", product.ID)
	order2.UserID = "user-2"
	if _, created, err := repo.CreatePaymentOrderWithLimit(order2, 5); err != nil || !created {
		t.Fatalf("order2 created=%v err=%v", created, err)
	}
	// order1 收到延迟付款回调：库存为 0 时必须转入异常待对账，不能超卖发放积分。
	completed, granted, err := repo.CompletePaymentOrder(order1.ProviderID, order1.MerchantOrderNo, PaymentEvidence{
		ProviderTradeNo: "late-trade-1", ProviderStatus: "SUCCESS", AmountFen: order1.ChargeAmountFen, Currency: order1.ChargeCurrency, PaidAt: time.Now(),
	})
	if !errors.Is(err, ErrPaymentClosedOrderReconcileRequired) || granted || completed.Status != model.PaymentOrderReviewRequired {
		t.Fatalf("late payment with 0 stock = status:%s granted:%v err:%v", completed.Status, granted, err)
	}
	var ledgerCount int64
	if err := db.Model(&model.CreditLedgerEntry{}).Where("payment_order_id = ?", order1.ID).Count(&ledgerCount).Error; err != nil || ledgerCount != 0 {
		t.Fatalf("unexpected credit ledger on review_required order: count=%d err=%v", ledgerCount, err)
	}
}

func TestPaymentOrderBackoffPreventsQueryAndCloseStarvation(t *testing.T) {
	db := openPaymentTestDB(t)
	repo := New(db)
	now := time.Now()
	failing := paymentLimitTestOrder("fail-old", "p")
	failing.Status = model.PaymentOrderPending
	failing.CreatedAt = now.Add(-2 * time.Hour)
	failing.ExpiresAt = now.Add(-time.Hour)
	healthy := paymentLimitTestOrder("ok-new", "p")
	healthy.Status = model.PaymentOrderPending
	healthy.CreatedAt = now.Add(-1 * time.Hour)
	healthy.ExpiresAt = now.Add(-30 * time.Minute)
	if err := db.Create(failing).Error; err != nil {
		t.Fatal(err)
	}
	if err := db.Create(healthy).Error; err != nil {
		t.Fatal(err)
	}
	if err := repo.RecordPaymentQueryFailure(failing.ID, "epay_query_unsupported", now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	toQuery, err := repo.PaymentOrdersNeedingQuery(now.Add(-time.Minute), 1)
	if err != nil || len(toQuery) != 1 || toQuery[0].ID != healthy.ID {
		t.Fatalf("query queue starved by backed-off order: %+v err=%v", toQuery, err)
	}
	claimed, err := repo.ClaimExpiredPaymentOrders(1)
	if err != nil || len(claimed) != 1 || claimed[0].ID != failing.ID {
		t.Fatalf("first claim = %+v err=%v", claimed, err)
	}
	if err := repo.RestoreClosingPaymentOrderWithBackoff(failing.ID, "epay_close_unsupported", now.Add(time.Hour)); err != nil {
		t.Fatal(err)
	}
	nextClaim, err := repo.ClaimExpiredPaymentOrders(1)
	if err != nil || len(nextClaim) != 1 || nextClaim[0].ID != healthy.ID {
		t.Fatalf("close queue starved by backed-off order: %+v err=%v", nextClaim, err)
	}
}

// Sample target for Night Crew: a tiny pricing module carrying the
// kind of mechanical tech debt SonarQube flags every day. The night
// crew fixes the safe issues and reports the rest.
export function discountFor(tier, subtotal) {
  var rate = 0;
  if (tier == "gold") {
    rate = 0.2;
  } else if (tier == "silver") {
    rate = 0.1;
  }
  console.log("discount tier", tier, rate);
  return Math.round(subtotal * rate * 100) / 100;
}

export function totalWithTax(subtotal, taxRate) {
  var total = subtotal * (1 + taxRate);
  return Math.round(total * 100) / 100;
}

export function parseCoupon(text) {
  try {
    return JSON.parse(text);
  } catch (error) {}
  return null;
}

// TODO: support stackable coupons once product decides the rules.
export function applyCoupon(total, coupon) {
  if (coupon == null) return total;
  return Math.max(0, total - coupon.amount);
}

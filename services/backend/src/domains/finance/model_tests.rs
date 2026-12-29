use super::{format_amount_minor_units, money};

#[test]
fn amount_formatting_keeps_two_decimal_places() {
    assert_eq!(format_amount_minor_units(1200), "12.00");
    assert_eq!(format_amount_minor_units(1234), "12.34");
    assert_eq!(money(-1234).amount, "-12.34");
}

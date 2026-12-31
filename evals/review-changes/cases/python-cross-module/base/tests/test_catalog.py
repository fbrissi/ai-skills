from catalog.labels import shelf_label
from catalog.sku import normalize_sku


def test_spellings_are_equal():
    assert normalize_sku("Desk_Lamp 2") == normalize_sku("desk-lamp-2") == "desk-lamp-2"


def test_shelf_label_uses_capitals():
    assert shelf_label("desk_lamp", "Desk lamp") == "DESK-LAMP | Desk lamp"

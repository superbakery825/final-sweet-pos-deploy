from fastapi import APIRouter, Depends, HTTPException, Request
from sqlalchemy.orm import Session
from typing import Optional, Dict, Any
from backend.database import get_db
from backend import models
from backend.api.auth import require_admin

router = APIRouter(prefix="/settings", tags=["Settings"])

def serialize_company_settings(cs: models.CompanySetting) -> Dict[str, Any]:
    if not cs:
        return {}
    return {
        "id": cs.id,
        # Both camelCase and snake_case for full frontend compatibility
        "companyName": cs.company_name or "My Company",
        "company_name": cs.company_name or "My Company",
        "logo": cs.logo,
        "address": cs.address or "",
        "phone1": cs.phone_1 or "",
        "phone_1": cs.phone_1 or "",
        "phone2": cs.phone_2 or "",
        "phone_2": cs.phone_2 or "",
        "printerType": cs.printer_type or "a4",
        "printer_type": cs.printer_type or "a4",
        "receiptRowHeight": cs.receipt_row_height or 28,
        "receipt_row_height": cs.receipt_row_height or 28,
        "receiptItemNameWidth": cs.receipt_item_name_width or 39,
        "receipt_item_name_width": cs.receipt_item_name_width or 39,
        "receiptQuantityWidth": cs.receipt_quantity_width or 16,
        "receipt_quantity_width": cs.receipt_quantity_width or 16,
        "receiptPriceWidth": cs.receipt_price_width or 15,
        "receipt_price_width": cs.receipt_price_width or 15,
        "receiptTotalWidth": cs.receipt_total_width or 20,
        "receipt_total_width": cs.receipt_total_width or 20,
        "receiptHeaderFontSize": cs.receipt_header_font_size or 19,
        "receipt_header_font_size": cs.receipt_header_font_size or 19,
        "receiptBodyFontSize": cs.receipt_body_font_size or 10,
        "receipt_body_font_size": cs.receipt_body_font_size or 10,
        "receiptFooterFontSize": cs.receipt_footer_font_size or 10,
        "receipt_footer_font_size": cs.receipt_footer_font_size or 10,
        "receiptFooterNote": cs.receipt_footer_note or "Thanks for shopping with us! Visit again.",
        "receipt_footer_note": cs.receipt_footer_note or "Thanks for shopping with us! Visit again.",
        "receiptSmsEnabled": bool(cs.receipt_sms_enabled),
        "receipt_sms_enabled": bool(cs.receipt_sms_enabled),
        "receiptSmsTemplate": cs.receipt_sms_template or "Thanks for shopping with us! Visit again. — {companyName}",
        "receipt_sms_template": cs.receipt_sms_template or "Thanks for shopping with us! Visit again. — {companyName}",
        "receiptPrintableWidthMm": float(cs.receipt_printable_width_mm if cs.receipt_printable_width_mm is not None else 72.0),
        "receipt_printable_width_mm": float(cs.receipt_printable_width_mm if cs.receipt_printable_width_mm is not None else 72.0),
        "receiptHorizontalOffsetMm": float(cs.receipt_horizontal_offset_mm if cs.receipt_horizontal_offset_mm is not None else 0.0),
        "receipt_horizontal_offset_mm": float(cs.receipt_horizontal_offset_mm if cs.receipt_horizontal_offset_mm is not None else 0.0),
        "receiptTopPaddingMm": float(cs.receipt_top_padding_mm if cs.receipt_top_padding_mm is not None else 0.0),
        "receipt_top_padding_mm": float(cs.receipt_top_padding_mm if cs.receipt_top_padding_mm is not None else 0.0),
    }

@router.get("/company")
def get_company_settings(db: Session = Depends(get_db)):
    cs = db.query(models.CompanySetting).first()
    if not cs:
        cs = models.CompanySetting(
            id=0,
            company_name="Super Bakery & Confectionery Store",
            printer_type="a4"
        )
    return serialize_company_settings(cs)

@router.put("/company", dependencies=[Depends(require_admin)])
def update_company_settings(data: Dict[str, Any], db: Session = Depends(get_db)):
    cs = db.query(models.CompanySetting).first()
    if not cs:
        cs = models.CompanySetting()
        db.add(cs)
        db.flush()

    # Map possible camelCase and snake_case incoming fields
    field_mappings = {
        "companyName": "company_name",
        "company_name": "company_name",
        "logo": "logo",
        "address": "address",
        "phone1": "phone_1",
        "phone_1": "phone_1",
        "phone2": "phone_2",
        "phone_2": "phone_2",
        "printerType": "printer_type",
        "printer_type": "printer_type",
        "receiptRowHeight": "receipt_row_height",
        "receipt_row_height": "receipt_row_height",
        "receiptItemNameWidth": "receipt_item_name_width",
        "receipt_item_name_width": "receipt_item_name_width",
        "receiptQuantityWidth": "receipt_quantity_width",
        "receipt_quantity_width": "receipt_quantity_width",
        "receiptPriceWidth": "receipt_price_width",
        "receipt_price_width": "receipt_price_width",
        "receiptTotalWidth": "receipt_total_width",
        "receipt_total_width": "receipt_total_width",
        "receiptHeaderFontSize": "receipt_header_font_size",
        "receipt_header_font_size": "receipt_header_font_size",
        "receiptBodyFontSize": "receipt_body_font_size",
        "receipt_body_font_size": "receipt_body_font_size",
        "receiptFooterFontSize": "receipt_footer_font_size",
        "receipt_footer_font_size": "receipt_footer_font_size",
        "receiptFooterNote": "receipt_footer_note",
        "receipt_footer_note": "receipt_footer_note",
        "receiptSmsEnabled": "receipt_sms_enabled",
        "receipt_sms_enabled": "receipt_sms_enabled",
        "receiptSmsTemplate": "receipt_sms_template",
        "receipt_sms_template": "receipt_sms_template",
        "receiptPrintableWidthMm": "receipt_printable_width_mm",
        "receipt_printable_width_mm": "receipt_printable_width_mm",
        "receiptHorizontalOffsetMm": "receipt_horizontal_offset_mm",
        "receipt_horizontal_offset_mm": "receipt_horizontal_offset_mm",
        "receiptTopPaddingMm": "receipt_top_padding_mm",
        "receipt_top_padding_mm": "receipt_top_padding_mm",
    }

    for incoming_key, model_col in field_mappings.items():
        if incoming_key in data:
            val = data[incoming_key]
            if model_col == "receipt_printable_width_mm" and val is not None:
                val = max(58.0, min(78.0, float(val)))
            elif model_col == "receipt_horizontal_offset_mm" and val is not None:
                val = max(-6.0, min(6.0, float(val)))
            elif model_col == "receipt_top_padding_mm" and val is not None:
                val = max(0.0, min(15.0, float(val)))
            setattr(cs, model_col, val)

    db.commit()
    db.refresh(cs)
    return serialize_company_settings(cs)

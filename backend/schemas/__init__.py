from pydantic import BaseModel, ConfigDict, Field, AliasChoices, field_validator, computed_field
from typing import Optional, List, Any, Union
from datetime import datetime, date as dt_date, date
from decimal import Decimal

# Categories
class CategoryBase(BaseModel):
    name: str

class CategoryCreate(CategoryBase):
    pass

class CategoryUpdate(CategoryBase):
    name: Optional[str] = None

class Category(CategoryBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# Manufacturers
class ManufacturerBase(BaseModel):
    name: str

class ManufacturerCreate(ManufacturerBase):
    pass

class ManufacturerUpdate(ManufacturerBase):
    name: Optional[str] = None

class Manufacturer(ManufacturerBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# Vendors
class VendorBase(BaseModel):
    name: str
    contact: Optional[str] = None
    address: Optional[str] = None
    distributor_name: Optional[str] = Field(None, validation_alias=AliasChoices('distributor_name', 'distributorName'))
    pending_balance: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('pending_balance', 'pendingBalance'))
    last_visit: Optional[datetime] = Field(None, validation_alias=AliasChoices('last_visit', 'lastVisit'))
    is_active: Optional[bool] = Field(True, validation_alias=AliasChoices('is_active', 'isActive'))
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class VendorCreate(VendorBase):
    pass

class VendorUpdate(VendorBase):
    name: Optional[str] = None
    is_active: Optional[bool] = None
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class Vendor(VendorBase):
    id: int
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

# PriceGroups
class PriceGroupBase(BaseModel):
    name: str

class PriceGroupCreate(PriceGroupBase):
    pass

class PriceGroupUpdate(PriceGroupBase):
    name: Optional[str] = None

class PriceGroup(PriceGroupBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# BankAccounts
class BankAccountBase(BaseModel):
    bank_name: str
    account_number: str
    balance: Optional[Decimal] = Decimal('0')

class BankAccountCreate(BankAccountBase):
    pass

class BankAccountUpdate(BankAccountBase):
    bank_name: Optional[str] = None
    account_number: Optional[str] = None

class BankAccount(BankAccountBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# Items
class ItemBase(BaseModel):
    name: str
    name_urdu: Optional[str] = Field(None, validation_alias=AliasChoices('name_urdu', 'nameUrdu'))
    category_id: Optional[int] = Field(None, validation_alias=AliasChoices('category_id', 'categoryId'))
    manufacturer_id: Optional[int] = Field(None, validation_alias=AliasChoices('manufacturer_id', 'manufacturerId'))
    category_name: Optional[str] = Field(None, validation_alias=AliasChoices('category_name', 'categoryName'))
    manufacturer_name: Optional[str] = Field(None, validation_alias=AliasChoices('manufacturer_name', 'manufacturerName'))
    cost_price: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('cost_price', 'costPrice'))
    sale_price_1: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('sale_price_1', 'salePrice1'))
    sale_price_2: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('sale_price_2', 'salePrice2'))
    sale_price_3: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('sale_price_3', 'salePrice3'))
    sale_price_4: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('sale_price_4', 'salePrice4'))
    stock: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('stock'))
    primary_unit: Optional[str] = Field(None, validation_alias=AliasChoices('primary_unit', 'primaryUnit'))
    secondary_unit: Optional[str] = Field(None, validation_alias=AliasChoices('secondary_unit', 'secondaryUnit'))
    primary_purchase_rate: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('primary_purchase_rate', 'primaryPurchaseRate'))
    units_in_primary: Optional[int] = Field(1, validation_alias=AliasChoices('units_in_primary', 'unitsInPrimary'))
    reorder_level: Optional[int] = Field(0, validation_alias=AliasChoices('reorder_level', 'reorderLevel'))
    expiry_date: Optional[Union[date, str]] = Field(None, validation_alias=AliasChoices('expiry_date', 'expiryDate'))
    barcode: Optional[str] = Field(None, validation_alias=AliasChoices('barcode'))
    is_active: Optional[bool] = Field(True, validation_alias=AliasChoices('is_active', 'isActive'))
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

    @field_validator("barcode", mode="before")
    @classmethod
    def clean_barcode(cls, v):
        if v is None:
            return None
        v_str = str(v).strip()
        return v_str if v_str else None

    @field_validator("expiry_date", mode="before")
    @classmethod
    def clean_expiry_date(cls, v):
        if not v or (isinstance(v, str) and not v.strip()):
            return None
        return v

    @field_validator("cost_price", "sale_price_1", "sale_price_2", "sale_price_3", "sale_price_4", "stock", "primary_purchase_rate", mode="before")
    @classmethod
    def clean_decimal(cls, v):
        if v is None or v == "":
            return Decimal('0')
        return Decimal(str(v))

    @field_validator("units_in_primary", "reorder_level", mode="before")
    @classmethod
    def clean_int(cls, v):
        if v is None or v == "":
            return 0
        return int(v)

class ItemCreate(ItemBase):
    pass

class ItemUpdate(BaseModel):
    name: Optional[str] = None
    name_urdu: Optional[str] = Field(None, validation_alias=AliasChoices('name_urdu', 'nameUrdu'))
    category_id: Optional[int] = Field(None, validation_alias=AliasChoices('category_id', 'categoryId'))
    manufacturer_id: Optional[int] = Field(None, validation_alias=AliasChoices('manufacturer_id', 'manufacturerId'))
    category_name: Optional[str] = Field(None, validation_alias=AliasChoices('category_name', 'categoryName'))
    manufacturer_name: Optional[str] = Field(None, validation_alias=AliasChoices('manufacturer_name', 'manufacturerName'))
    cost_price: Optional[Decimal] = Field(None, validation_alias=AliasChoices('cost_price', 'costPrice'))
    sale_price_1: Optional[Decimal] = Field(None, validation_alias=AliasChoices('sale_price_1', 'salePrice1'))
    sale_price_2: Optional[Decimal] = Field(None, validation_alias=AliasChoices('sale_price_2', 'salePrice2'))
    sale_price_3: Optional[Decimal] = Field(None, validation_alias=AliasChoices('sale_price_3', 'salePrice3'))
    sale_price_4: Optional[Decimal] = Field(None, validation_alias=AliasChoices('sale_price_4', 'salePrice4'))
    stock: Optional[Decimal] = Field(None, validation_alias=AliasChoices('stock'))
    primary_unit: Optional[str] = Field(None, validation_alias=AliasChoices('primary_unit', 'primaryUnit'))
    secondary_unit: Optional[str] = Field(None, validation_alias=AliasChoices('secondary_unit', 'secondaryUnit'))
    primary_purchase_rate: Optional[Decimal] = Field(None, validation_alias=AliasChoices('primary_purchase_rate', 'primaryPurchaseRate'))
    units_in_primary: Optional[int] = Field(None, validation_alias=AliasChoices('units_in_primary', 'unitsInPrimary'))
    reorder_level: Optional[int] = Field(None, validation_alias=AliasChoices('reorder_level', 'reorderLevel'))
    expiry_date: Optional[Union[date, str]] = Field(None, validation_alias=AliasChoices('expiry_date', 'expiryDate'))
    barcode: Optional[str] = Field(None, validation_alias=AliasChoices('barcode'))
    is_active: Optional[bool] = Field(None, validation_alias=AliasChoices('is_active', 'isActive'))
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

    @field_validator("barcode", mode="before")
    @classmethod
    def clean_barcode(cls, v):
        if v is None:
            return None
        v_str = str(v).strip()
        return v_str if v_str else None

    @field_validator("expiry_date", mode="before")
    @classmethod
    def clean_expiry_date(cls, v):
        if not v or (isinstance(v, str) and not v.strip()):
            return None
        return v

    @field_validator("cost_price", "sale_price_1", "sale_price_2", "sale_price_3", "sale_price_4", "stock", "primary_purchase_rate", mode="before")
    @classmethod
    def clean_decimal(cls, v):
        if v is None or v == "":
            return None
        return Decimal(str(v))

    @field_validator("units_in_primary", "reorder_level", mode="before")
    @classmethod
    def clean_int(cls, v):
        if v is None or v == "":
            return None
        return int(v)

class Item(ItemBase):
    id: int
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

# ItemPrices
class ItemPriceBase(BaseModel):
    item_id: Optional[int] = Field(None, validation_alias=AliasChoices('item_id', 'itemId'))
    price_group_id: int = Field(..., validation_alias=AliasChoices('price_group_id', 'priceGroupId'))
    price: Decimal
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class ItemPriceCreate(ItemPriceBase):
    pass

class ItemPriceUpdate(ItemPriceBase):
    item_id: Optional[int] = Field(None, validation_alias=AliasChoices('item_id', 'itemId'))
    price_group_id: Optional[int] = Field(None, validation_alias=AliasChoices('price_group_id', 'priceGroupId'))
    price: Optional[Decimal] = None
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class ItemPrice(ItemPriceBase):
    id: int
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

# Customers
class CustomerBase(BaseModel):
    name: str
    phone: Optional[str] = None
    address: Optional[str] = None
    type: Optional[str] = "customer"
    pending_balance: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('pending_balance', 'pendingBalance'))
    price_group_id: Optional[int] = Field(None, validation_alias=AliasChoices('price_group_id', 'priceGroupId'))
    last_visit: Optional[datetime] = Field(None, validation_alias=AliasChoices('last_visit', 'lastVisit'))
    is_active: Optional[bool] = Field(True, validation_alias=AliasChoices('is_active', 'isActive'))
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class CustomerCreate(CustomerBase):
    pass

class CustomerUpdate(CustomerBase):
    name: Optional[str] = None
    is_active: Optional[bool] = None
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class Customer(CustomerBase):
    id: int
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

# PhoneBookEntries
class PhoneBookEntryBase(BaseModel):
    name: str
    phone: str
    category: Optional[str] = "Other"
    address: Optional[str] = None
    city_name: Optional[str] = Field(None, validation_alias=AliasChoices('city_name', 'cityName', 'city'))
    business_name: Optional[str] = Field(None, validation_alias=AliasChoices('business_name', 'businessName', 'business', 'company'))
    notes: Optional[str] = None
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class PhoneBookEntryCreate(PhoneBookEntryBase):
    pass

class PhoneBookEntryUpdate(BaseModel):
    name: Optional[str] = None
    phone: Optional[str] = None
    category: Optional[str] = None
    address: Optional[str] = None
    city_name: Optional[str] = Field(None, validation_alias=AliasChoices('city_name', 'cityName', 'city'))
    business_name: Optional[str] = Field(None, validation_alias=AliasChoices('business_name', 'businessName', 'business', 'company'))
    notes: Optional[str] = None
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class PhoneBookEntry(PhoneBookEntryBase):
    id: int
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

    @computed_field
    @property
    def cityName(self) -> Optional[str]:
        return self.city_name

    @computed_field
    @property
    def businessName(self) -> Optional[str]:
        return self.business_name

    @computed_field
    @property
    def createdAt(self) -> datetime:
        return self.created_at

    @computed_field
    @property
    def updatedAt(self) -> datetime:
        return self.updated_at

# Sales
class SaleItemInput(BaseModel):
    item_id: int = Field(validation_alias=AliasChoices('item_id', 'itemId'))
    quantity: Decimal
    rate: Decimal
    cost: Optional[Decimal] = Decimal('0')
    total: Optional[Decimal] = None
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class SaleBase(BaseModel):
    customer_id: Optional[int] = Field(None, validation_alias=AliasChoices('customer_id', 'customerId'))
    vendor_id: Optional[int] = Field(None, validation_alias=AliasChoices('vendor_id', 'vendorId'))
    total_amount: Decimal = Field(..., validation_alias=AliasChoices('total_amount', 'totalAmount'))
    paid_amount: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('paid_amount', 'paidAmount'))
    payment_method: str = Field("cash", validation_alias=AliasChoices('payment_method', 'paymentMethod'))
    bank_account_id: Optional[int] = Field(None, validation_alias=AliasChoices('bank_account_id', 'bankAccountId'))
    bank_paid: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('bank_paid', 'bankPaid'))
    cash_paid: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('cash_paid', 'cashPaid'))
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class SaleCreate(BaseModel):
    customer_id: Optional[int] = Field(None, validation_alias=AliasChoices('customer_id', 'customerId'))
    vendor_id: Optional[int] = Field(None, validation_alias=AliasChoices('vendor_id', 'vendorId'))
    total_amount: Optional[Decimal] = Field(None, validation_alias=AliasChoices('total_amount', 'totalAmount'))
    discount: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('discount'))
    paid_amount: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('paid_amount', 'paidAmount'))
    bank_paid: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('bank_paid', 'bankPaid'))
    cash_paid: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('cash_paid', 'cashPaid'))
    payment_method: Optional[str] = Field("cash", validation_alias=AliasChoices('payment_method', 'paymentMethod'))
    bank_account_id: Optional[int] = Field(None, validation_alias=AliasChoices('bank_account_id', 'bankAccountId'))
    date: Optional[Union[datetime, date]] = None
    items: List[SaleItemInput] = []
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

    @field_validator("customer_id", "vendor_id", "bank_account_id", mode="before")
    @classmethod
    def clean_fk_ids(cls, v):
        if not v or v == "" or v == 0 or v == "0":
            return None
        try:
            val = int(v)
            return val if val > 0 else None
        except Exception:
            return None

class SaleUpdate(BaseModel):
    customer_id: Optional[int] = Field(None, validation_alias=AliasChoices('customer_id', 'customerId'))
    vendor_id: Optional[int] = Field(None, validation_alias=AliasChoices('vendor_id', 'vendorId'))
    total_amount: Optional[Decimal] = Field(None, validation_alias=AliasChoices('total_amount', 'totalAmount'))
    paid_amount: Optional[Decimal] = Field(None, validation_alias=AliasChoices('paid_amount', 'paidAmount'))
    bank_paid: Optional[Decimal] = Field(None, validation_alias=AliasChoices('bank_paid', 'bankPaid'))
    cash_paid: Optional[Decimal] = Field(None, validation_alias=AliasChoices('cash_paid', 'cashPaid'))
    payment_method: Optional[str] = Field(None, validation_alias=AliasChoices('payment_method', 'paymentMethod'))
    bank_account_id: Optional[int] = Field(None, validation_alias=AliasChoices('bank_account_id', 'bankAccountId'))
    items: Optional[List[SaleItemInput]] = None
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

    @field_validator("customer_id", "vendor_id", "bank_account_id", mode="before")
    @classmethod
    def clean_fk_ids(cls, v):
        if not v or v == "" or v == 0 or v == "0":
            return None
        try:
            val = int(v)
            return val if val > 0 else None
        except Exception:
            return None

class Sale(BaseModel):
    id: int
    customer_id: Optional[int] = None
    vendor_id: Optional[int] = None
    total_amount: Decimal
    paid_amount: Decimal
    bank_paid: Decimal = Decimal('0')
    payment_method: str
    bank_account_id: Optional[int] = None
    date: Union[datetime, date]
    model_config = ConfigDict(from_attributes=True)

# SaleItems
class SaleItemBase(BaseModel):
    sale_id: int
    item_id: int
    quantity: Decimal
    rate: Decimal
    cost: Decimal
    total: Decimal

class SaleItemCreate(SaleItemBase):
    pass

class SaleItemUpdate(SaleItemBase):
    sale_id: Optional[int] = None
    item_id: Optional[int] = None
    quantity: Optional[Decimal] = None
    rate: Optional[Decimal] = None
    cost: Optional[Decimal] = None
    total: Optional[Decimal] = None

class SaleItem(SaleItemBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# Purchases
class PurchaseItemInput(BaseModel):
    item_id: int = Field(validation_alias=AliasChoices('item_id', 'itemId'))
    quantity: Decimal
    cost: Decimal
    total: Optional[Decimal] = None
    reorder_level: Optional[int] = Field(None, validation_alias=AliasChoices('reorder_level', 'reorderLevel'))
    expiry_date: Optional[Union[datetime, date]] = Field(None, validation_alias=AliasChoices('expiry_date', 'expiryDate'))
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class PurchaseBase(BaseModel):
    vendor_id: Optional[int] = Field(None, validation_alias=AliasChoices('vendor_id', 'vendorId'))
    customer_id: Optional[int] = Field(None, validation_alias=AliasChoices('customer_id', 'customerId'))
    total_amount: Decimal = Field(..., validation_alias=AliasChoices('total_amount', 'totalAmount'))
    paid_amount: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('paid_amount', 'paidAmount'))
    bank_paid: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('bank_paid', 'bankPaid'))
    cash_paid: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('cash_paid', 'cashPaid'))
    payment_method: str = Field("cash", validation_alias=AliasChoices('payment_method', 'paymentMethod'))
    bank_account_id: Optional[int] = Field(None, validation_alias=AliasChoices('bank_account_id', 'bankAccountId'))
    notes: Optional[str] = None
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class PurchaseCreate(BaseModel):
    vendor_id: Optional[int] = Field(None, validation_alias=AliasChoices('vendor_id', 'vendorId'))
    customer_id: Optional[int] = Field(None, validation_alias=AliasChoices('customer_id', 'customerId'))
    total_amount: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('total_amount', 'totalAmount'))
    discount: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('discount'))
    paid_amount: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('paid_amount', 'paidAmount'))
    bank_paid: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('bank_paid', 'bankPaid'))
    cash_paid: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('cash_paid', 'cashPaid'))
    payment_method: Optional[str] = Field("cash", validation_alias=AliasChoices('payment_method', 'paymentMethod'))
    bank_account_id: Optional[int] = Field(None, validation_alias=AliasChoices('bank_account_id', 'bankAccountId'))
    notes: Optional[str] = None
    date: Optional[Union[datetime, date]] = None
    items: List[PurchaseItemInput] = []
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

    @field_validator("vendor_id", "customer_id", "bank_account_id", mode="before")
    @classmethod
    def clean_fk_ids(cls, v):
        if not v or v == "" or v == 0 or v == "0":
            return None
        try:
            val = int(v)
            return val if val > 0 else None
        except Exception:
            return None

class PurchaseUpdate(BaseModel):
    vendor_id: Optional[int] = Field(None, validation_alias=AliasChoices('vendor_id', 'vendorId'))
    customer_id: Optional[int] = Field(None, validation_alias=AliasChoices('customer_id', 'customerId'))
    total_amount: Optional[Decimal] = Field(None, validation_alias=AliasChoices('total_amount', 'totalAmount'))
    paid_amount: Optional[Decimal] = Field(None, validation_alias=AliasChoices('paid_amount', 'paidAmount'))
    bank_paid: Optional[Decimal] = Field(None, validation_alias=AliasChoices('bank_paid', 'bankPaid'))
    cash_paid: Optional[Decimal] = Field(None, validation_alias=AliasChoices('cash_paid', 'cashPaid'))
    payment_method: Optional[str] = Field(None, validation_alias=AliasChoices('payment_method', 'paymentMethod'))
    bank_account_id: Optional[int] = Field(None, validation_alias=AliasChoices('bank_account_id', 'bankAccountId'))
    notes: Optional[str] = None
    items: Optional[List[PurchaseItemInput]] = None
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

    @field_validator("vendor_id", "customer_id", "bank_account_id", mode="before")
    @classmethod
    def clean_fk_ids(cls, v):
        if not v or v == "" or v == 0 or v == "0":
            return None
        try:
            val = int(v)
            return val if val > 0 else None
        except Exception:
            return None

class Purchase(PurchaseBase):
    id: int
    date: Union[datetime, date]
    model_config = ConfigDict(from_attributes=True)

# PurchaseItems
class PurchaseItemBase(BaseModel):
    purchase_id: int
    item_id: int
    quantity: Decimal
    cost: Decimal
    total: Decimal
    reorder_level: Optional[int] = None
    expiry_date: Optional[date] = None

class PurchaseItemCreate(PurchaseItemBase):
    pass

class PurchaseItemUpdate(PurchaseItemBase):
    purchase_id: Optional[int] = None
    item_id: Optional[int] = None
    quantity: Optional[Decimal] = None
    cost: Optional[Decimal] = None
    total: Optional[Decimal] = None

class PurchaseItem(PurchaseItemBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# SaleReturns
class SaleReturnBase(BaseModel):
    sale_id: Optional[int] = None
    customer_id: Optional[int] = None
    total_amount: Decimal
    notes: Optional[str] = None

class SaleReturnCreate(SaleReturnBase):
    date: Optional[datetime] = None

class SaleReturnUpdate(SaleReturnBase):
    total_amount: Optional[Decimal] = None

class SaleReturn(SaleReturnBase):
    id: int
    date: datetime
    model_config = ConfigDict(from_attributes=True)

# SaleReturnItems
class SaleReturnItemBase(BaseModel):
    return_id: int
    item_id: int
    quantity: Decimal
    rate: Decimal
    total: Decimal

class SaleReturnItemCreate(SaleReturnItemBase):
    pass

class SaleReturnItemUpdate(SaleReturnItemBase):
    return_id: Optional[int] = None
    item_id: Optional[int] = None
    quantity: Optional[Decimal] = None
    rate: Optional[Decimal] = None
    total: Optional[Decimal] = None

class SaleReturnItem(SaleReturnItemBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# PurchaseReturns
class PurchaseReturnBase(BaseModel):
    purchase_id: Optional[int] = None
    vendor_id: Optional[int] = None
    customer_id: Optional[int] = None
    total_amount: Decimal
    notes: Optional[str] = None

class PurchaseReturnCreate(PurchaseReturnBase):
    date: Optional[datetime] = None

class PurchaseReturnUpdate(PurchaseReturnBase):
    total_amount: Optional[Decimal] = None

class PurchaseReturn(PurchaseReturnBase):
    id: int
    date: datetime
    model_config = ConfigDict(from_attributes=True)

# PurchaseReturnItems
class PurchaseReturnItemBase(BaseModel):
    return_id: int
    item_id: int
    quantity: Decimal
    cost: Decimal
    total: Decimal

class PurchaseReturnItemCreate(PurchaseReturnItemBase):
    pass

class PurchaseReturnItemUpdate(PurchaseReturnItemBase):
    return_id: Optional[int] = None
    item_id: Optional[int] = None
    quantity: Optional[Decimal] = None
    cost: Optional[Decimal] = None
    total: Optional[Decimal] = None

class PurchaseReturnItem(PurchaseReturnItemBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# CashBalance
class CashBalanceBase(BaseModel):
    balance: Optional[Decimal] = Decimal('0')

class CashBalanceCreate(CashBalanceBase):
    pass

class CashBalanceUpdate(CashBalanceBase):
    pass

class CashBalance(CashBalanceBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# AccountTransfers
class AccountTransferBase(BaseModel):
    from_type: str
    from_bank_id: Optional[int] = None
    to_type: str
    to_bank_id: Optional[int] = None
    amount: Decimal
    notes: Optional[str] = None

class AccountTransferCreate(AccountTransferBase):
    date: Optional[datetime] = None

class AccountTransferUpdate(AccountTransferBase):
    from_type: Optional[str] = None
    to_type: Optional[str] = None
    amount: Optional[Decimal] = None

class AccountTransfer(AccountTransferBase):
    id: int
    date: datetime
    model_config = ConfigDict(from_attributes=True)

# FinancialTransactions
class FinancialTransactionBase(BaseModel):
    account_type: str
    bank_account_id: Optional[int] = None
    transaction_type: str
    amount: Decimal
    description: Optional[str] = None
    notes: Optional[str] = None
    reference_id: Optional[int] = None
    reference_type: Optional[str] = None
    customer_id: Optional[int] = None
    vendor_id: Optional[int] = None

class FinancialTransactionCreate(FinancialTransactionBase):
    date: Optional[datetime] = None

class FinancialTransactionUpdate(FinancialTransactionBase):
    account_type: Optional[str] = None
    transaction_type: Optional[str] = None
    amount: Optional[Decimal] = None

class FinancialTransaction(FinancialTransactionBase):
    id: int
    date: datetime
    model_config = ConfigDict(from_attributes=True)

# HeldSales
class HeldSaleBase(BaseModel):
    customer_id: Optional[int] = None
    vendor_id: Optional[int] = None
    bank_account_id: Optional[int] = None
    payment_method: Optional[str] = "cash"
    cash_paid: Optional[Decimal] = Decimal('0')
    bank_paid: Optional[Decimal] = Decimal('0')
    is_return_mode: Optional[bool] = False
    return_notes: Optional[str] = None
    cart_data: str
    total_amount: Optional[Decimal] = Decimal('0')
    discount: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('discount'))

class HeldSaleCreate(HeldSaleBase):
    pass

class HeldSaleUpdate(HeldSaleBase):
    cart_data: Optional[str] = None

class HeldSale(HeldSaleBase):
    id: int
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)

# HeldPurchases
class HeldPurchaseBase(BaseModel):
    vendor_id: Optional[int] = None
    customer_id: Optional[int] = None
    bank_account_id: Optional[int] = None
    payment_method: Optional[str] = "cash"
    cash_paid: Optional[Decimal] = Decimal('0')
    bank_paid: Optional[Decimal] = Decimal('0')
    purchase_date: date
    purchase_notes: Optional[str] = None
    is_return_mode: Optional[bool] = False
    return_notes: Optional[str] = None
    cart_data: str
    total_amount: Optional[Decimal] = Decimal('0')
    discount: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices('discount'))

class HeldPurchaseCreate(HeldPurchaseBase):
    pass

class HeldPurchaseUpdate(HeldPurchaseBase):
    purchase_date: Optional[date] = None
    cart_data: Optional[str] = None

class HeldPurchase(HeldPurchaseBase):
    id: int
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)

# CompanySettings
class CompanySettingBase(BaseModel):
    company_name: Optional[str] = "My Company"
    logo: Optional[str] = None
    address: Optional[str] = None
    phone_1: Optional[str] = None
    phone_2: Optional[str] = None
    printer_type: Optional[str] = "a4"
    receipt_row_height: Optional[int] = 28
    receipt_item_name_width: Optional[int] = 39
    receipt_quantity_width: Optional[int] = 16
    receipt_price_width: Optional[int] = 15
    receipt_total_width: Optional[int] = 20
    receipt_header_font_size: Optional[int] = 19
    receipt_body_font_size: Optional[int] = 10
    receipt_footer_font_size: Optional[int] = 10
    receipt_footer_note: Optional[str] = "Thanks for shopping with us! Visit again."
    receipt_sms_enabled: Optional[bool] = False
    receipt_sms_template: Optional[str] = "Thanks for shopping with us! Visit again. — {companyName}"
    receipt_printable_width_mm: Optional[float] = 72.0
    receipt_horizontal_offset_mm: Optional[float] = 0.0
    receipt_top_padding_mm: Optional[float] = 0.0

class CompanySettingCreate(CompanySettingBase):
    pass

class CompanySettingUpdate(CompanySettingBase):
    pass

class CompanySetting(CompanySettingBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# DayClosings
class DayClosingBase(BaseModel):
    business_date: date
    actual_cash: Decimal
    variance: Decimal
    notes: Optional[str] = None
    closed_by: Optional[int] = None
    closed_by_name: Optional[str] = None

class DayClosingCreate(DayClosingBase):
    pass

class DayClosingUpdate(DayClosingBase):
    business_date: Optional[date] = None
    actual_cash: Optional[Decimal] = None
    variance: Optional[Decimal] = None

class DayClosing(DayClosingBase):
    id: int
    closed_at: datetime
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)

# Reminders
class ReminderBase(BaseModel):
    title: str
    description: Optional[str] = None
    remind_at: datetime
    priority: Optional[str] = "normal"
    is_completed: Optional[bool] = False
    created_by: Optional[int] = None
    created_by_name: Optional[str] = None

class ReminderCreate(ReminderBase):
    pass

class ReminderUpdate(ReminderBase):
    title: Optional[str] = None
    remind_at: Optional[datetime] = None

class Reminder(ReminderBase):
    id: int
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)

# AuthUsers
class AuthUserBase(BaseModel):
    username: str
    display_name: str
    is_active: Optional[bool] = True

class AuthUserCreate(AuthUserBase):
    password_hash: str

class AuthUserUpdate(AuthUserBase):
    username: Optional[str] = None
    display_name: Optional[str] = None

class AuthUser(AuthUserBase):
    id: int
    created_at: datetime
    updated_at: datetime
    model_config = ConfigDict(from_attributes=True)

# AuthRoles
class AuthRoleBase(BaseModel):
    name: str
    label: str
    is_system: Optional[bool] = False

class AuthRoleCreate(AuthRoleBase):
    pass

class AuthRoleUpdate(AuthRoleBase):
    name: Optional[str] = None
    label: Optional[str] = None

class AuthRole(AuthRoleBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# AuthPermissions
class AuthPermissionBase(BaseModel):
    key: str
    label: str

class AuthPermissionCreate(AuthPermissionBase):
    pass

class AuthPermissionUpdate(AuthPermissionBase):
    key: Optional[str] = None
    label: Optional[str] = None

class AuthPermission(AuthPermissionBase):
    id: int
    model_config = ConfigDict(from_attributes=True)

# AuthUserRoles
class AuthUserRoleBase(BaseModel):
    user_id: int
    role_id: int

class AuthUserRoleCreate(AuthUserRoleBase):
    pass

class AuthUserRoleUpdate(AuthUserRoleBase):
    user_id: Optional[int] = None
    role_id: Optional[int] = None

class AuthUserRole(AuthUserRoleBase):
    model_config = ConfigDict(from_attributes=True)

# AuthRolePermissions
class AuthRolePermissionBase(BaseModel):
    role_id: int
    permission_id: int

class AuthRolePermissionCreate(AuthRolePermissionBase):
    pass

class AuthRolePermissionUpdate(AuthRolePermissionBase):
    role_id: Optional[int] = None
    permission_id: Optional[int] = None

class AuthRolePermission(AuthRolePermissionBase):
    model_config = ConfigDict(from_attributes=True)

# AuthUserPermissions
class AuthUserPermissionBase(BaseModel):
    user_id: int
    permission_id: int

class AuthUserPermissionCreate(AuthUserPermissionBase):
    pass

class AuthUserPermissionUpdate(AuthUserPermissionBase):
    user_id: Optional[int] = None
    permission_id: Optional[int] = None

class AuthUserPermission(AuthUserPermissionBase):
    model_config = ConfigDict(from_attributes=True)

# Employees
class EmployeeBase(BaseModel):
    name: str
    designation: Optional[str] = None
    phone: Optional[str] = None
    cnic_number: Optional[str] = Field(None, validation_alias=AliasChoices("cnic_number", "cnicNumber"))
    profile_photo: Optional[str] = Field(None, validation_alias=AliasChoices("profile_photo", "profilePhoto"))
    address: Optional[str] = None
    previous_balance: Optional[Decimal] = Field(Decimal('0'), validation_alias=AliasChoices("previous_balance", "previousBalance"))
    salary: Optional[Decimal] = Decimal('0')
    joining_date: Optional[date] = Field(None, validation_alias=AliasChoices("joining_date", "joiningDate"))
    relieving_date: Optional[date] = Field(None, validation_alias=AliasChoices("relieving_date", "relievingDate"))
    status: Optional[str] = "active"

    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

    @field_validator("name", mode="before")
    @classmethod
    def clean_employee_name(cls, v):
        if v is None or not str(v).strip():
            raise ValueError("Employee name is required.")
        return str(v).strip()

    @field_validator("previous_balance", "salary", mode="before")
    @classmethod
    def clean_employee_decimals(cls, v):
        if v is None or (isinstance(v, str) and not v.strip()):
            return Decimal('0')
        return Decimal(str(v).strip())

    @field_validator("joining_date", "relieving_date", mode="before")
    @classmethod
    def clean_employee_dates(cls, v):
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        if isinstance(v, str) and len(v.strip()) >= 10:
            return v.strip()[:10]
        return v

class EmployeeCreate(EmployeeBase):
    effective_date: Optional[date] = Field(None, validation_alias=AliasChoices("effective_date", "effectiveDate"))

    @field_validator("effective_date", mode="before")
    @classmethod
    def clean_create_effective_date(cls, v):
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        if isinstance(v, str) and len(v.strip()) >= 10:
            return v.strip()[:10]
        return v

class EmployeeUpdate(BaseModel):
    name: Optional[str] = None
    designation: Optional[str] = None
    phone: Optional[str] = None
    cnic_number: Optional[str] = Field(None, validation_alias=AliasChoices("cnic_number", "cnicNumber"))
    profile_photo: Optional[str] = Field(None, validation_alias=AliasChoices("profile_photo", "profilePhoto"))
    address: Optional[str] = None
    previous_balance: Optional[Decimal] = Field(None, validation_alias=AliasChoices("previous_balance", "previousBalance"))
    salary: Optional[Decimal] = None
    joining_date: Optional[date] = Field(None, validation_alias=AliasChoices("joining_date", "joiningDate"))
    relieving_date: Optional[date] = Field(None, validation_alias=AliasChoices("relieving_date", "relievingDate"))
    status: Optional[str] = None
    effective_date: Optional[date] = Field(None, validation_alias=AliasChoices("effective_date", "effectiveDate"))

    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

    @field_validator("name", mode="before")
    @classmethod
    def clean_update_name(cls, v):
        if v is None:
            return None
        if not str(v).strip():
            raise ValueError("Employee name cannot be empty.")
        return str(v).strip()

    @field_validator("previous_balance", "salary", mode="before")
    @classmethod
    def clean_update_decimals(cls, v):
        if v is None:
            return None
        if isinstance(v, str) and not v.strip():
            return Decimal('0')
        return Decimal(str(v).strip())

    @field_validator("joining_date", "relieving_date", "effective_date", mode="before")
    @classmethod
    def clean_update_dates(cls, v):
        if v is None or (isinstance(v, str) and not v.strip()):
            return None
        if isinstance(v, str) and len(v.strip()) >= 10:
            return v.strip()[:10]
        return v

class Employee(EmployeeBase):
    id: int
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

# Employee Salary History
class EmployeeSalaryHistoryBase(BaseModel):
    employee_id: int = Field(..., validation_alias=AliasChoices("employee_id", "employeeId"))
    salary: Decimal
    effective_from: date = Field(..., validation_alias=AliasChoices("effective_from", "effectiveFrom"))
    effective_to: Optional[date] = Field(None, validation_alias=AliasChoices("effective_to", "effectiveTo"))
    notes: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class EmployeeSalaryHistoryCreate(EmployeeSalaryHistoryBase):
    pass

class EmployeeSalaryHistory(EmployeeSalaryHistoryBase):
    id: int
    created_at: Optional[datetime] = None

    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

# Attendance
class AttendanceBase(BaseModel):
    employee_id: int = Field(..., validation_alias=AliasChoices("employee_id", "employeeId"))
    date: Optional[Union[dt_date, str]] = None
    status: str
    check_in: Optional[str] = Field(None, validation_alias=AliasChoices("check_in", "checkIn"))
    check_out: Optional[str] = Field(None, validation_alias=AliasChoices("check_out", "checkOut"))
    notes: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class AttendanceCreate(AttendanceBase):
    pass

class AttendanceUpdate(BaseModel):
    employee_id: Optional[int] = Field(None, validation_alias=AliasChoices("employee_id", "employeeId"))
    date: Optional[Union[dt_date, str]] = None
    status: Optional[str] = None
    check_in: Optional[str] = Field(None, validation_alias=AliasChoices("check_in", "checkIn"))
    check_out: Optional[str] = Field(None, validation_alias=AliasChoices("check_out", "checkOut"))
    notes: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class Attendance(AttendanceBase):
    id: int
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

# Salaries
class SalaryBase(BaseModel):
    employee_id: int = Field(..., validation_alias=AliasChoices("employee_id", "employeeId"))
    month: str
    amount: Decimal
    payment_method: str = Field("cash", validation_alias=AliasChoices("payment_method", "paymentMethod"))
    bank_account_id: Optional[int] = Field(None, validation_alias=AliasChoices("bank_account_id", "bankAccountId"))
    notes: Optional[str] = None
    status: Optional[str] = "paid"

    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class SalaryCreate(SalaryBase):
    payment_date: Optional[Union[datetime, str]] = Field(None, validation_alias=AliasChoices("payment_date", "paymentDate"))

class SalaryUpdate(BaseModel):
    employee_id: Optional[int] = Field(None, validation_alias=AliasChoices("employee_id", "employeeId"))
    month: Optional[str] = None
    amount: Optional[Decimal] = None
    payment_date: Optional[Union[datetime, str]] = Field(None, validation_alias=AliasChoices("payment_date", "paymentDate"))
    payment_method: Optional[str] = Field(None, validation_alias=AliasChoices("payment_method", "paymentMethod"))
    bank_account_id: Optional[int] = Field(None, validation_alias=AliasChoices("bank_account_id", "bankAccountId"))
    notes: Optional[str] = None
    status: Optional[str] = None

    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

class Salary(SalaryBase):
    id: int
    payment_date: datetime
    model_config = ConfigDict(populate_by_name=True, from_attributes=True)

# Expenses
class ExpenseBase(BaseModel):
    date: date
    category: str
    description: Optional[str] = None
    amount: Decimal
    payment_method: Optional[str] = "cash"
    bank_account_id: Optional[int] = None
    notes: Optional[str] = None

class ExpenseCreate(ExpenseBase):
    pass

class ExpenseUpdate(ExpenseBase):
    date: Optional[date] = None
    category: Optional[str] = None
    amount: Optional[Decimal] = None

class Expense(ExpenseBase):
    id: int
    created_at: Optional[datetime] = None
    model_config = ConfigDict(from_attributes=True)

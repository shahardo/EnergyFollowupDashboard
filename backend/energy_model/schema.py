"""מודלי Pydantic שמשקפים את סכמות ה-Zod של הדשבורד (src/schema/index.ts, פורמט v2 ב-SI): אותם שדות, אותם טווחים.

השדות נקראים כמו ב-JSON (camelCase). המודלים בודקים קלט של ה-API וקבצים שמורים; המנוע עצמו עובד על
dict-ים בצורת ה-JSON (model_dump(exclude_none=True)). tests/test_schema.py בודק שהשדות זהים לאלה של Zod.
"""

from __future__ import annotations

from datetime import date as _date
from typing import Annotated, Literal

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, model_validator

SCHEMA_VERSION = "energy-dashboard/v2"

Year = Annotated[int, Field(ge=2000, le=2100)]
#: A rule's start year: 0 is allowed (a `residual` rule has no start year of its own).
RuleYear = Annotated[int, Field(ge=0, le=2100)]
NonNeg = Annotated[float, Field(ge=0)]
Unit = Annotated[float, Field(ge=0, le=1)]
AxisScore = Annotated[float, Field(ge=0, le=10)]
DemandPreset = Literal["low", "medium", "high"]
SupplyPreset = Literal["reference", "declared", "tested"]


def _real_date(value: str) -> str:
    """A `YYYY-MM-DD` that is a day that exists (``2025-13-45`` and ``2025-02-30`` are not)."""
    try:
        _date.fromisoformat(value)
    except ValueError as e:
        raise ValueError("not a real calendar date") from e
    return value


IsoDate = Annotated[str, Field(pattern=r"^\d{4}-\d{2}-\d{2}$"), AfterValidator(_real_date)]


class Model(BaseModel):
    """Base of the file models: unknown fields are ignored, like Zod's default `z.object` (a saved file may carry
    fields from a newer version; they are dropped on load). NaN / Infinity are refused in every float. The request
    bodies of the API (`Pair`, `RunRequest`, ...) are `Strict` instead: an unknown field there is a mistake."""

    model_config = ConfigDict(extra="ignore", allow_inf_nan=False)


class Strict(BaseModel):
    """Base of the API's request bodies: an unknown field is a 422, and NaN / Infinity are refused."""

    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


#: A yearly growth rate as a fraction: more than -100% and at most +100% per year (a larger one overflows `(1+g)^t`).
GrowthRate = Annotated[float, Field(gt=-1, le=1)]


# ---------- demand ----------
class NonElectric(Model):
    fuels: NonNeg
    gas: NonNeg
    growthRate: GrowthRate
    electrifyOffset: NonNeg | None = None


class DemandSeriesPoint(Model):
    year: Year
    electricity: NonNeg
    fuels: NonNeg
    gas: NonNeg


def _sorted_by_year(points: list[DemandSeriesPoint]) -> list[DemandSeriesPoint]:
    if any(b.year < a.year for a, b in zip(points, points[1:])):
        raise ValueError("series must be sorted by year")
    return points


DemandSeries = Annotated[list[DemandSeriesPoint], Field(min_length=1, max_length=200), AfterValidator(_sorted_by_year)]


class SubSector(Model):
    key: Annotated[str, Field(min_length=1)]
    label: str
    elecShare: Unit
    fuelShare: Unit
    growthRate: GrowthRate | None = None
    series: DemandSeries | None = None


class EndUseSpec(Model):
    efficiency: Annotated[float, Field(gt=0)] | None = None
    capitalCost: NonNeg | None = None
    fixedCost: NonNeg | None = None
    operatingLife: Annotated[int, Field(gt=0)] | None = None
    capacityFactor: Annotated[float, Field(gt=0, le=1)] | None = None


class EndUse(Model):
    electricity: EndUseSpec | None = None
    fuels: EndUseSpec | None = None
    gas: EndUseSpec | None = None


class SectorDemand(Model):
    key: Annotated[str, Field(min_length=1)]
    label: str
    baseEnergy: NonNeg
    growthRate: GrowthRate
    curve: Literal["linear", "exp", "s"]
    sMidYear: Year | None = None
    efficiencyRate: Unit
    loadFactor: Annotated[float, Field(gt=0, le=1)]
    nonElectric: NonElectric | None = None
    subSectors: Annotated[list[SubSector], Field(max_length=100)] | None = None
    series: DemandSeries | None = None
    endUse: EndUse | None = None


class Measures(Model):
    efficiency: Annotated[float, Field(ge=0, le=0.4)]
    saving: Annotated[float, Field(ge=0, le=0.4)]


class DemandScenario(Model):
    id: str
    name: str
    preset: DemandPreset | None = None
    baseYear: Year
    horizonYear: Year
    sectors: Annotated[list[SectorDemand], Field(max_length=100)]
    measures: Measures | None = None

    @model_validator(mode="after")
    def _years(self):
        if self.horizonYear <= self.baseYear:
            raise ValueError("שנת האופק חייבת להיות אחרי שנת הבסיס")
        return self


# ---------- supply ----------
class Slope(Model):
    start: Year
    slope: NonNeg


class Ramp(Model):
    start: Year
    rate: NonNeg
    rampYears: NonNeg


class Share(Model):
    start: Year
    share: Unit


class SolarRule(Model):
    base: NonNeg
    slope: NonNeg


class ImportRule(Model):
    start: Year
    step: NonNeg
    stepYears: Annotated[int, Field(ge=1)]
    steps: Annotated[int, Field(ge=1)]


class ScenarioPlanParams(Model):
    solar: SolarRule
    solarRooftop: Slope
    solarAgro: Slope
    importElectricity: ImportRule
    geothermal: Ramp
    fusion: Ramp
    cleanFuels: Share
    hydrogen: Share

    @model_validator(mode="before")
    @classmethod
    def _legacy_groups(cls, data):
        """A legacy file's 30% / 40% panel groups (`solar30`, `solar40`) are the rooftop / agro-PV groups now."""
        if isinstance(data, dict) and ("solar30" in data or "solar40" in data):
            rest = {k: v for k, v in data.items() if k not in ("solar30", "solar40")}
            return {**rest, "solarRooftop": data.get("solar30"), "solarAgro": data.get("solar40")}
        return data


class SourceRule(Model):
    """A build-out rule (mirror of SourceRuleSchema): `rate` is added every year from `start` (inclusive), ramped in
    over `rampYears`, plus `initial` once, capped by `total`. W and W/yr (fractions for the fuel bands)."""

    mode: Literal["rule", "points", "residual"]
    start: RuleYear
    initial: NonNeg
    rate: NonNeg
    rampYears: NonNeg
    total: NonNeg | None = None


class CapacityPoint(Model):
    year: Year
    power: NonNeg


class SupplySource(Model):
    key: Annotated[str, Field(min_length=1)]
    label: str
    enabled: bool
    renewable: bool
    capacity: Annotated[list[CapacityPoint], Field(min_length=1, max_length=200)]
    capacityFactor: Unit
    capacityCredit: Unit
    retireYear: Year | None = None
    maxPower: NonNeg | None = None
    capitalCost: NonNeg | None = None
    fixedCost: NonNeg | None = None
    variableCost: NonNeg | None = None
    operatingLife: Annotated[int, Field(gt=0)] | None = None
    efficiency: Annotated[float, Field(gt=0)] | None = None
    inputFuel: str | None = None
    emissionFactor: float | None = None
    earliestYear: Year | None = None
    realisticYear: Year | None = None
    profile: str | None = None
    maxBuildRate: NonNeg | None = None
    landUse: NonNeg | None = None
    landUseImprovement: Unit | None = None
    rule: SourceRule | None = None


class SupplyScenario(Model):
    id: str
    name: str
    preset: SupplyPreset | None = None
    demandPreset: DemandPreset | None = None
    demandScenarioRef: str | None = None
    sources: Annotated[list[SupplySource], Field(max_length=100)]
    fillPriority: Annotated[list[str], Field(max_length=100)]
    planParams: ScenarioPlanParams | None = None


# ---------- Model assumptions (OSeMOSYS runs) ----------
FiniteNonNeg = Annotated[float, Field(ge=0, allow_inf_nan=False)]


class CarbonPricePoint(Model):
    year: Year
    price: FiniteNonNeg


class CarbonPrice(Model):
    """A carbon price path ($/kg): linear between the points, flat after the last, 0 before the first."""

    points: list[CarbonPricePoint]

    @model_validator(mode="after")
    def _sorted(self):
        years = [p.year for p in self.points]
        if years != sorted(set(years)):
            raise ValueError("carbon price points must be sorted by year, one point per year")
        return self


class SystemOverrides(Model):
    """Settings of an optimisation run that override the sample system in energySystem.json (all optional)."""

    discountRate: Annotated[float, Field(ge=0, le=0.3)] | None = None
    reserveMargin: Annotated[float, Field(ge=1, le=3)] | None = None
    carbonPrice: CarbonPrice | None = None
    fuelPrices: dict[str, FiniteNonNeg] | None = None
    fuelPricesEnd: dict[str, FiniteNonNeg] | None = None
    gasAnnualMax: FiniteNonNeg | None = None
    gasTotalMax: FiniteNonNeg | None = None
    emissionTarget: Annotated[float, Field(ge=0, le=1)] | None = None
    cdrPrice: CarbonPrice | None = None


# ---------- tracking ----------
class Milestone(Model):
    name: str
    date: IsoDate
    done: bool


class Project(Model):
    id: Annotated[str, Field(min_length=1)]
    name: Annotated[str, Field(min_length=1)]
    channel: Annotated[str, Field(min_length=1)]
    owner: str
    power: NonNeg | None = None
    plannedStart: IsoDate
    plannedEnd: IsoDate
    progress: Unit
    status: Literal["on-track", "at-risk", "delayed"] | None = None
    milestones: Annotated[list[Milestone], Field(max_length=50)]
    notes: str | None = None

    @model_validator(mode="after")
    def _dates(self):
        if self.plannedEnd < self.plannedStart:
            raise ValueError("תאריך הסיום חייב להיות אחרי תאריך ההתחלה")
        return self


class ProjectsData(Model):
    id: str
    name: str
    asOf: IsoDate
    projects: Annotated[list[Project], Field(max_length=500)]


class TrilemmaScore(Model):
    security: AxisScore
    affordability: AxisScore
    sustainability: AxisScore
    feasibility: Unit


# ---------- saved files ----------
class DemandFile(Model):
    schema_: Literal["energy-dashboard/v2"] = Field(alias="schema")
    kind: Literal["demand"]
    savedAt: str
    data: DemandScenario


class SupplyFile(Model):
    schema_: Literal["energy-dashboard/v2"] = Field(alias="schema")
    kind: Literal["supply"]
    savedAt: str
    data: SupplyScenario


class ProjectsFile(Model):
    schema_: Literal["energy-dashboard/v2"] = Field(alias="schema")
    kind: Literal["projects"]
    savedAt: str
    data: ProjectsData


def dump(m: BaseModel) -> dict:
    """המודל כ-dict בצורת ה-JSON (בלי שדות ריקים), לשימוש במנוע."""
    return m.model_dump(exclude_none=True, by_alias=True)

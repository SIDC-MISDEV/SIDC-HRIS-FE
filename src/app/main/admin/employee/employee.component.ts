import { AfterViewChecked, Component, OnInit, ViewEncapsulation } from "@angular/core";
import { FormBuilder, FormGroup } from "@angular/forms";
import { NgbModal, NgbModalRef } from "@ng-bootstrap/ng-bootstrap";
import { ColumnMode, SelectionType } from "@swimlane/ngx-datatable";
import * as feather from "feather-icons";
import { defer, forkJoin, Observable, of, throwError } from "rxjs";
import { catchError, map, switchMap } from "rxjs/operators";

import { EmployeesService } from "app/api/sidc-hris-services/employees-information-api";
import { PositionsService } from "app/api/sidc-hris-services/structure-api/api/positions.service";
import { DepartmentsService } from "app/api/sidc-hris-services/structure-api/api/departments.service";
import { BranchesService } from "app/api/sidc-hris-services/structure-api/api/branches.service";
import { RegionsService } from "app/api/sidc-hris-services/structure-api/api/regions.service";
import { DivisionsService } from "app/api/sidc-hris-services/structure-api/api/divisions.service";
import { StrategicGroupsService } from "app/api/sidc-hris-services/structure-api/api/strategicGroups.service";

// =============================================================================
// SETTINGS FOR THE CSV BULK UPLOAD (edit values here)
// =============================================================================
interface LookupItem {
  id: string;
  name: string;
  code?: string;
  parentId?: string;
}

// ---------- Patterns ----------
const GUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

// Separates a new branch/department name from its region/division inside one key: "Coopmart||Palawan"
const SEP = "||";

// ---------- Required columns ----------
const REQUIRED_FIELDS = ["employeeNumber", "firstName", "lastName"];

// ---------- Type conversion (CSV text -> JSON type) ----------
const NUMBER_FIELDS = new Set([
  "gender", "civilStatus", "employmentStatus", "addressType", "level",
  "yearStarted", "yearGraduated", "basicSalary", "currentDailyRate",
  "promotionalAllowance", "incentiveAllowance", "hazardPay",
]);

const BOOLEAN_FIELDS = new Set([
  "isActive", "isCurrent", "isGraduate", "isBeneficiary", "isPrimary",
]);

// Normalized to yyyy-MM-dd (Excel saves them as M/D/YYYY)
const DATE_FIELDS = new Set([
  "dateOfBirth", "dateHired", "startDateAgencyEmployment",
  "startDateProbationaryEmployment", "startDateRegularEmployment",
  "effectiveFrom", "effectiveTo",
]);

// Words in the HR sheet -> numbers the API expects
const ENUM_WORDS: Record<string, Record<string, number>> = {
  gender: { male: 1, female: 2 },
  civilStatus: { single: 1, married: 2, widowed: 3, separated: 4, annulled: 5 },
  employmentStatus: { agency: 1, probationary: 2, contractual: 3, "regular 1": 4, "regular 2": 5, "regular 3": 6 },
  addressType: { present: 1, permanent: 2 },
};

// ---------- Name -> ID lookups ----------
// These columns may contain a NAME (e.g. "Associate Software Engineer") or an ID.
const LOOKUP_FIELDS = new Set(["positionId", "departmentId", "branchId", "strategicGroupId"]);

const LOOKUP_LABELS: Record<string, string> = {
  positionId: "Positions",
  departmentId: "Departments",
  branchId: "Branches",
  strategicGroupId: "Strategic groups",
  regionId: "Regions",
  divisionId: "Divisions",
};

// Friendly headers (no "Id") -> real field paths. Old "...Id" headers still work.
const HEADER_ALIASES: Record<string, string> = {
  "assignments[0].position": "assignments[0].positionId",
  "assignments[0].department": "assignments[0].departmentId",
  "assignments[0].branch": "assignments[0].branchId",
  "assignments[0].strategicGroup": "assignments[0].strategicGroupId",
};

// ---------- Region/Division ----------
// "Region/Division" is ONE column in the HR sheet. A new name is a REGION unless listed here
// (then it is a DIVISION). Names that already exist in the system are recognised automatically.
// A unit under a division becomes a DEPARTMENT; under a region it becomes a BRANCH.
const DIVISION_NAMES = new Set([
  "executive", "finance", "shared services", "marketing and sales",
  "feed mill", "reach (support)", "return (support)",
]);

// Helper columns: used to create NEW branches/departments, never sent in the employee payload
const PARENT_COLUMNS = new Set(["regionName", "divisionName", "departmentOrBranch", "regionOrDivision"]);

// ---------- Downloadable template ----------
const TEMPLATE_HEADERS = [
  // Personal info
  "employeeNumber", "firstName", "middleName", "lastName", "suffix",
  "dateOfBirth", "livingGeneration", "birthplace", "gender", "civilStatus",
  "nationality", "religion", "bloodType", "memberCode",
  "contactNumberOne", "contactNumberTwo", "email",
  "mothersMaidenName", "fathersName", "photoUrl",
  // Employment dates
  "dateHired", "startDateAgencyEmployment", "startDateProbationaryEmployment",
  "startDateRegularEmployment", "isActive",
  // Government IDs
  "governmentIds.sssNumber", "governmentIds.pagIbigNumber",
  "governmentIds.philHealthNumber", "governmentIds.tinNumber",
  "governmentIds.healthCardNumber",
  // Assignment
  "assignments[0].position", "assignments[0].departmentOrBranch",
  "assignments[0].regionOrDivision", "assignments[0].strategicGroup",
  "assignments[0].employmentStatus", "assignments[0].contractDuration",
  "assignments[0].effectiveFrom", "assignments[0].effectiveTo",
  "assignments[0].isCurrent",
  // Dependents
  "dependents[0].name", "dependents[0].relationship", "dependents[0].gender",
  "dependents[0].dateOfBirth", "dependents[0].isBeneficiary",
  // Addresses
  "addresses[0].addressType", "addresses[0].street", "addresses[0].barangay",
  "addresses[0].city", "addresses[0].province", "addresses[0].zipCode",
  // Emergency contacts
  "emergencyContacts[0].name", "emergencyContacts[0].relationship",
  "emergencyContacts[0].contactNumber", "emergencyContacts[0].address",
  "emergencyContacts[0].isPrimary",
  // Compensation
  "compensations[0].basicSalary", "compensations[0].currentDailyRate",
  "compensations[0].promotionalAllowance", "compensations[0].incentiveAllowance",
  "compensations[0].hazardPay", "compensations[0].regionGoverningWageRate",
  "compensations[0].incomeClassification",
];

// =============================================================================
// SMALL HELPER FUNCTIONS (they don't use the component)
// =============================================================================
/** Splits one CSV line, respecting "quoted, values" and "" escapes. */
function parseCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = "";
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const char = line[i];
    if (char === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (char === "," && !inQuotes) {
      result.push(current);
      current = "";
    } else {
      current += char;
    }
  }
  result.push(current);
  return result;
}

/** Last part of a header path: "assignments[0].positionId" -> "positionId" */
function lastSegment(header: string): string {
  return header.match(/[^.\[\]]+/g)?.pop() ?? header;
}

/** setDeep(obj, "assignments[0].positionId", v) builds obj.assignments[0].positionId = v */
function setDeep(target: any, path: string, value: any) {
  const keys = path.match(/[^.\[\]]+/g) || [];
  let current = target;

  keys.forEach((key, i) => {
    if (i === keys.length - 1) {
      current[key] = value;
      return;
    }
    if (current[key] === undefined) {
      current[key] = /^\d+$/.test(keys[i + 1]) ? [] : {};
    }
    current = current[key];
  });
}

/** Accepts yyyy-MM-dd or M/D/YYYY (Excel) and returns yyyy-MM-dd. */
function normalizeDate(raw: string): string {
  if (ISO_DATE.test(raw)) {
    return raw;
  }

  const m = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (m) {
    const month = Number(m[1]);
    const day = Number(m[2]);
    const year = Number(m[3]);
    const d = new Date(year, month - 1, day);
    // reject impossible dates like 2/31/2024
    if (d.getFullYear() === year && d.getMonth() === month - 1 && d.getDate() === day) {
      return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    }
  }
  return raw; // left as-is so validation can flag it
}

/** Converts text to date / number / boolean, based on the last part of the header path. */
function convertValue(header: string, raw: string): any {
  const field = lastSegment(header);

  if (DATE_FIELDS.has(field)) {
    return normalizeDate(raw);
  }
  if (NUMBER_FIELDS.has(field)) {
    const word = ENUM_WORDS[field]?.[raw.trim().toLowerCase()];
    if (word !== undefined) {
      return word;
    }
    const n = Number(raw);
    return isNaN(n) ? raw : n;
  }
  if (BOOLEAN_FIELDS.has(field)) {
    return ["true", "1", "yes", "y"].includes(raw.toLowerCase());
  }
  return raw;
}

/** Short unique code from a name: "Associate Software Engineer" -> "ASE" (adds 2, 3... if taken). */
function makeCode(name: string, used: Set<string>): string {
  const words = name.toUpperCase().replace(/[^A-Z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const base = (words.length > 1 ? words.map((w) => w[0]).join("") : words[0] ?? "X").slice(0, 10);

  let code = base;
  let n = 2;
  while (used.has(code.toLowerCase())) {
    code = `${base}${n++}`;
  }
  used.add(code.toLowerCase());
  return code;
}

/** Turns an HttpErrorResponse (or Error) into readable messages for the modal. */
function extractErrors(err: any): string[] {
  if (err instanceof Error) {
    return [err.message];
  }
  const body = err?.error;
  const messages: string[] = [];

  // ASP.NET ValidationProblemDetails: { errors: { "Field": ["msg1", "msg2"] } }
  if (body?.errors && typeof body.errors === "object") {
    Object.keys(body.errors).forEach((field) => {
      const val = body.errors[field];
      (Array.isArray(val) ? val : [val]).forEach((m) => messages.push(`${field}: ${m}`));
    });
  }
  if (messages.length) {
    return messages;
  }

  if (typeof body === "string" && body) {
    return [body];
  }
  if (body?.message || body?.title || body?.detail) {
    return [body.detail ?? body.message ?? body.title];
  }
  if (err?.status === 404) {
    return ["Upload endpoint not found (404). Check the API URL."];
  }
  if (err?.status === 0) {
    return [`Cannot reach the server${err?.url ? " (" + err.url + ")" : ""}. Check your connection or CORS settings.`];
  }
  return [`Upload failed (${err?.status ?? "unknown error"}).`];
}

// =============================================================================
// COMPONENT
// =============================================================================
@Component({
  selector: "app-employee",
  templateUrl: "./employee.component.html",
  styleUrls: ["./employee.component.scss"],
  encapsulation: ViewEncapsulation.None,
})
export class EmployeeComponent implements OnInit, AfterViewChecked {
  // ---------------------------------------------------------------------------
  // Page / table
  // ---------------------------------------------------------------------------
  public contentHeader: object;
  public ColumnMode = ColumnMode;
  public SelectionType = SelectionType;
  public rows = [];
  public filterEmployeeForm!: FormGroup;
  public isEmployeeInfoVisible = true;
  public page = { pageNumber: 0, size: 10, totalCount: 0, totalPages: undefined };

  private allRows: any[] = []; // rows saved so far
  private pendingRows: any[] = []; // rows from the chosen CSV, waiting for "Upload"

  // ---------------------------------------------------------------------------
  // Bulk upload state
  // ---------------------------------------------------------------------------
  public selectedFile: File | null = null;
  public parsedEmployees: any[] = [];
  public uploadErrors: string[] = [];
  public uploadWarnings: string[] = [];
  public isUploading = false;
  public isPreviewing = false; // true while CSV data is shown in the table but not saved yet
  public uploadSuccess = false;
  private uploadModalRef: NgbModalRef | null = null;

  // ---------------------------------------------------------------------------
  // Lookups (existing items from the server)
  // ---------------------------------------------------------------------------
  private lookups: Record<string, LookupItem[]> = {
    positionId: [],
    departmentId: [],
    branchId: [],
    strategicGroupId: [],
    regionId: [],
    divisionId: [],
  };

  // Names found in the CSV that do not exist yet; they are created on upload.
  // field -> (lowercase key -> name as first written in the file)
  private newLookupNames: Record<string, Map<string, string>> = {};

  constructor(
    private formBuilder: FormBuilder,
    private modalService: NgbModal,
    private employeesService: EmployeesService,
    private positionsService: PositionsService,
    private departmentsService: DepartmentsService,
    private branchesService: BranchesService,
    private strategicGroupsService: StrategicGroupsService,
    private regionsService: RegionsService,
    private divisionsService: DivisionsService
  ) {
    // The structure services need the same API address / auth as EmployeesService
    const api: any = this.employeesService;
    [
      this.positionsService,
      this.departmentsService,
      this.branchesService,
      this.strategicGroupsService,
      this.regionsService,
      this.divisionsService,
    ].forEach((svc: any) => {
      svc.basePath = api.basePath;
      svc.configuration = api.configuration;
    });
  }

  ngOnInit(): void {
    feather.replace();
    this.contentHeader = {
      headerTitle: "Employees",
      actionButton: false,
      breadcrumb: {
        type: "",
        links: [
          { name: "Home", isLink: true, link: "/admin/" },
          { name: "Employees", isLink: false },
        ],
      },
    };

    this.filterEmployeeForm = this.formBuilder.group({
      employeeName: [null],
      employeeCode: [null],
      employmentStatusId: [0],
      filterInclusion: [null],
      immediateSuperior: [null],
      jobTitle: [null],
      departmentId: [0],
    });

    this.loadAllLookups();
    this.setPage({ offset: 0 });
  }

  ngAfterViewChecked() {
    feather.replace();
  }

  // ===========================================================================
  // PAGE & TABLE
  // ===========================================================================

  toggleEmployeeInfoVisibility() {
    this.isEmployeeInfoVisible = !this.isEmployeeInfoVisible;
    setTimeout(() => feather.replace());
  }

  /** Client-side paging. While previewing, the table shows the CSV rows; otherwise the saved rows. */
  setPage(pageInfo) {
    const source = this.isPreviewing ? this.pendingRows : this.allRows;
    this.page.pageNumber = pageInfo.offset;
    this.page.totalCount = source.length;

    const start = this.page.pageNumber * this.page.size;
    this.rows = source.slice(start, start + this.page.size);
  }

  /** Highlights rows that come from the CSV and are not saved yet. */
  public getRowClass = () => ({ "row-pending": this.isPreviewing });

  /** One parsed CSV employee (nested JSON) -> one flat table row. */
  private toTableRow(emp: any) {
    const a = emp.assignments?.[0] ?? {};
    return {
      id: emp.employeeNumber,
      employeeCode: emp.employeeNumber,
      firstName: emp.firstName,
      lastName: emp.lastName,
      jobTitle: this.nameOf("positionId", a.positionId),
      status: this.statusLabel(a.employmentStatus),
      // the sheet has one "Department/Branch" column: show whichever one this row has
      department: a.departmentId
        ? this.nameOf("departmentId", a.departmentId)
        : this.nameOf("branchId", a.branchId),
      immediateSuperior: "-", // not in the CSV
    };
  }

  /** ID -> name for the table. */
  private nameOf(field: string, id: string | undefined): string {
    if (!id) {
      return "-";
    }
    const found = this.lookups[field].find((x) => x.id === id)?.name;
    if (found) {
      return found;
    }
    // not an ID: it is a new name from the CSV that will be created on upload
    return GUID.test(id) ? "-" : `${id.split(SEP)[0]} (new)`;
  }

  /** Employment status number -> readable label. */
  private statusLabel(n: number | undefined): string {
    const words = ENUM_WORDS.employmentStatus;
    const word = Object.keys(words).find((w) => words[w] === n);
    return word ? word.replace(/\b\w/g, (c) => c.toUpperCase()) : "-";
  }

  // ===========================================================================
  // LOOKUPS: loading
  // ===========================================================================

  /** Asks the server for the full list of one kind (positions, branches, ...). */
  private fetchList(field: string): Observable<any> {
    const size = 1000; // big page so we get everything in one call
    switch (field) {
      case "positionId": return this.positionsService.getAllPositions(1, size);
      case "departmentId": return this.departmentsService.getAllDepartments(1, size);
      case "branchId": return this.branchesService.getAllBranches(1, size);
      case "strategicGroupId": return this.strategicGroupsService.getAllStrategicGroups(1, size);
      case "regionId": return this.regionsService.getAllRegions(1, size);
      default: return this.divisionsService.getAllDivisions(1, size);
    }
  }

  /** Loads every list when the page opens. A failed list is logged and left empty. */
  private loadAllLookups() {
    Object.keys(this.lookups).forEach((field) => {
      this.fetchList(field).subscribe({
        next: (res) => (this.lookups[field] = this.toLookupItems(res)),
        error: (e) => console.error(`Failed to load ${LOOKUP_LABELS[field].toLowerCase()}`, e),
      });
    });
  }

  /** Reloads the given lists (so IDs always come from the database). */
  private refreshLookups(fields: string[]): Observable<void> {
    if (!fields.length) {
      return of(undefined);
    }
    const calls = fields.map((field) =>
      this.fetchList(field).pipe(map((res) => (this.lookups[field] = this.toLookupItems(res))))
    );
    return forkJoin(calls).pipe(map(() => undefined));
  }

  /** The API may answer { data: [...] }, { data: { items: [...] } }, { items: [...] }, ... or a plain array. */
  private toLookupItems(res: any): LookupItem[] {
    const candidates = [res, res?.data, res?.value, res?.data?.items, res?.value?.items, res?.items, res?.results];
    const list: any[] = candidates.find((c) => Array.isArray(c)) ?? [];

    return list.map((x) => ({
      id: x.id,
      name: x.name ?? x.title ?? "",
      code: x.code,
      parentId: x.regionId ?? x.divisionId,
    }));
  }

  // ===========================================================================
  // LOOKUPS: searching
  // ===========================================================================

  /** Branches belong to a region, departments to a division. */
  private parentFieldOf(field: string): "regionId" | "divisionId" | null {
    return field === "branchId" ? "regionId" : field === "departmentId" ? "divisionId" : null;
  }

  /** An existing item with this name (and, for branches/departments, under this parent). */
  private findByName(field: string, name: string, parentId?: string): LookupItem | undefined {
    const key = name.trim().toLowerCase();
    return this.lookups[field].find(
      (x) => x.name.trim().toLowerCase() === key && (!parentId || !x.parentId || x.parentId === parentId)
    );
  }

  /** "Associate Software Engineer" (or an ID) -> ID. Returns null when it does not exist yet. */
  private resolveLookup(field: string, raw: string, parentRaw = ""): string | null {
    const text = raw.trim().toLowerCase();
    const byId = this.lookups[field].find((x) => x.id.toLowerCase() === text);
    if (byId) {
      return byId.id;
    }

    // a branch / department only matches when it sits under the same region / division
    const parentField = this.parentFieldOf(field);
    const parentId = parentField && parentRaw ? this.findByName(parentField, parentRaw)?.id : undefined;
    if (parentField && parentRaw && !parentId) {
      return GUID.test(raw) ? raw : null; // its parent is new, so it is new too
    }

    const found = this.findByName(field, raw, parentId);
    if (found) {
      return found.id;
    }
    // an unknown but well-formed ID is still allowed through
    return GUID.test(raw) ? raw : null;
  }

  // ===========================================================================
  // LOOKUPS: creating the ones that are missing
  // ===========================================================================

  /** What the banner shows: e.g. [{ label: "Positions", names: ["QA Analyst"] }] */
  get newItemsSummary(): { label: string; names: string[] }[] {
    return Object.keys(this.newLookupNames)
      .filter((f) => this.newLookupNames[f].size)
      .map((f) => ({
        label: LOOKUP_LABELS[f],
        names: Array.from(this.newLookupNames[f].values()).map((v) => {
          const [name, parent] = v.split(SEP);
          return parent ? `${name} (${parent})` : name;
        }),
      }));
  }

  /** Remembers a name from the CSV that does not exist yet (created later, on upload). */
  private rememberNew(field: string, key: string, display: string): string {
    const names = (this.newLookupNames[field] ??= new Map<string, string>());
    if (!names.has(key)) {
      names.set(key, display);
    }
    return names.get(key)!;
  }

  /** Remembers a region / division name from the CSV if it does not exist yet. */
  private registerNew(field: string, raw: string) {
    if (raw && !this.resolveLookup(field, raw)) {
      this.rememberNew(field, raw.toLowerCase(), raw);
    }
  }

  /** Sends one "create" request. Backend needs Code + Name; branch also RegionId, department DivisionId. */
  private sendCreate(field: string, code: string, name: string, parentId?: string): Observable<any> {
    switch (field) {
      case "positionId": return this.positionsService.createPositions({ code, name } as any);
      case "departmentId": return this.departmentsService.createDepartments({ code, name, divisionId: parentId } as any);
      case "branchId": return this.branchesService.createBranches({ code, name, regionId: parentId } as any);
      case "strategicGroupId": return this.strategicGroupsService.createStrategicGroups({ code, name } as any);
      case "regionId": return this.regionsService.createRegions({ code, name } as any);
      case "divisionId": return this.divisionsService.createDivisions({ code, name } as any);
      default: return throwError(new Error(`Cannot create "${field}".`));
    }
  }

  /** Creates one item and turns any failure into a readable message. */
  private createLookup(field: string, name: string, code: string, parentId?: string): Observable<void> {
    const label = LOOKUP_LABELS[field];
    return this.sendCreate(field, code, name, parentId).pipe(
      map((res) => {
        console.log(`Created ${label} "${name}":`, res);
      }),
      catchError((err) => {
        console.error(`Creating ${label} "${name}" failed:`, err);
        const where = err?.url ? ` (${err.url})` : "";
        const why = extractErrors(err).join("; ");
        return throwError(new Error(`Could not create ${label.toLowerCase()} "${name}"${where}: ${why}`));
      })
    );
  }

  /**
   * Creates every new name from the CSV (once each) and returns key -> ID per field.
   * Order: regions and divisions first, then the rest (branches need a region, departments a division).
   * After each step the lists are reloaded, so IDs come from the database.
   */
  private createMissingLookups(): Observable<Record<string, Record<string, string>>> {
    const usedCodes: Record<string, Set<string>> = {};
    const codesOf = (field: string) =>
      (usedCodes[field] ??= new Set(this.lookups[field].map((x) => (x.code ?? "").toLowerCase()).filter(Boolean)));

    const parentIdFor = (field: string, parentName?: string): string | undefined => {
      const parentField = this.parentFieldOf(field);
      return parentField && parentName ? this.findByName(parentField, parentName)?.id : undefined;
    };

    const createGroup = (fields: string[]): Observable<void> =>
      defer(() => {
        const calls: Observable<void>[] = [];

        fields.forEach((field) => {
          this.newLookupNames[field]?.forEach((value) => {
            const [name, parentName] = value.split(SEP);
            const parentId = parentIdFor(field, parentName);

            if (this.parentFieldOf(field) && !parentId) {
              throw new Error(
                `Cannot create ${LOOKUP_LABELS[field].toLowerCase()} "${name}": "${parentName}" was not found on the server.`
              );
            }
            if (this.findByName(field, name, parentId)) {
              return; // already exists (e.g. created by an earlier attempt)
            }
            calls.push(this.createLookup(field, name, makeCode(name, codesOf(field)), parentId));
          });
        });

        const create$: Observable<any> = calls.length ? forkJoin(calls) : of(null);
        const changed = fields.filter((f) => this.newLookupNames[f]?.size);
        return create$.pipe(switchMap(() => this.refreshLookups(changed)));
      });

    return createGroup(["regionId", "divisionId"]).pipe(
      switchMap(() => createGroup(["positionId", "departmentId", "branchId", "strategicGroupId"])),
      map(() => this.collectNewIds(parentIdFor))
    );
  }

  /** After creating, finds the ID of every new name: { positionId: { "qa analyst": "guid..." } } */
  private collectNewIds(
    parentIdFor: (field: string, parentName?: string) => string | undefined
  ): Record<string, Record<string, string>> {
    const resolved: Record<string, Record<string, string>> = {};

    Object.keys(this.newLookupNames).forEach((field) => {
      resolved[field] = {};
      this.newLookupNames[field].forEach((value, key) => {
        const [name, parentName] = value.split(SEP);
        const item = this.findByName(field, name, parentIdFor(field, parentName));
        if (!item) {
          throw new Error(`"${name}" was created but could not be found afterwards.`);
        }
        resolved[field][key] = item.id;
      });
    });
    return resolved;
  }

  /** Copy of the employees where new names are replaced by the IDs just created. */
  private withResolvedIds(resolved: Record<string, Record<string, string>>): any[] {
    return this.parsedEmployees.map((emp) => {
      const copy = JSON.parse(JSON.stringify(emp));

      (copy.assignments ?? []).forEach((a: any) => {
        LOOKUP_FIELDS.forEach((field) => {
          const v = a[field];
          if (typeof v === "string" && !GUID.test(v)) {
            a[field] = resolved[field]?.[v.trim().toLowerCase()] ?? v;
          }
          // the API expects GUIDs here; anything else would make the whole request fail
          if (typeof a[field] === "string" && !GUID.test(a[field])) {
            throw new Error(`Employee ${emp.employeeNumber}: "${field}" has no ID for "${String(a[field]).split(SEP)[0]}".`);
          }
        });
      });
      return copy;
    });
  }

  // ===========================================================================
  // BULK UPLOAD: modal & file selection
  // ===========================================================================

  openBulkUploadModal(modal) {
    this.resetUploadState();
    this.setPage({ offset: 0 }); // back to the saved rows
    this.uploadModalRef = this.modalService.open(modal, {
      centered: true,
      backdrop: "static",
      size: "lg",
      windowClass: "bulk-upload-modal",
    });
    // once the modal is rendered, open the file manager automatically
    setTimeout(() => {
      feather.replace();
      this.openFilePicker();
    }, 150);
  }

  /** Opens the OS file manager (also used by the dropzone click). */
  openFilePicker() {
    (document.getElementById("csvFileInput") as HTMLInputElement | null)?.click();
  }

  private resetUploadState() {
    this.selectedFile = null;
    this.parsedEmployees = [];
    this.uploadErrors = [];
    this.uploadWarnings = [];
    this.pendingRows = [];
    this.newLookupNames = {};
    this.isPreviewing = false;
    this.isUploading = false;
  }

  /** Cancels the preview: the table goes back to the saved rows. */
  discardPreview() {
    this.resetUploadState();
    this.setPage({ offset: 0 });
  }

  onCsvFileSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files && input.files[0];
    this.resetUploadState();

    if (!file) {
      return;
    }
    if (!file.name.toLowerCase().endsWith(".csv")) {
      this.uploadErrors = ["Please select a valid CSV file."];
      input.value = "";
      return;
    }

    this.selectedFile = file;

    const reader = new FileReader();
    reader.onload = () => {
      this.processCsv(reader.result as string);

      if (this.parsedEmployees.length && !this.uploadErrors.length) {
        // valid file: close the modal and show the CSV data in the page table
        this.pendingRows = this.parsedEmployees.map((e) => this.toTableRow(e));
        this.isPreviewing = true;
        this.uploadModalRef?.close();
        this.setPage({ offset: 0 });
      }
      // if there are errors, the modal stays open and lists them
      setTimeout(() => feather.replace());
    };
    reader.onerror = () => (this.uploadErrors = ["Failed to read the file."]);
    reader.readAsText(file);

    input.value = ""; // allow re-selecting the same file
  }

  // ===========================================================================
  // BULK UPLOAD: reading the CSV
  // ===========================================================================

  /** Reads the whole CSV text and fills parsedEmployees / uploadErrors. */
  private processCsv(csvText: string) {
    const lines = csvText
      .replace(/^\uFEFF/, "") // strip BOM (Excel)
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);

    if (lines.length < 2) {
      this.uploadErrors = ["The CSV file is empty or has no data rows."];
      return;
    }

    const headers = parseCsvLine(lines[0]).map((h) => HEADER_ALIASES[h.trim()] ?? h.trim());
    const missing = REQUIRED_FIELDS.filter((f) => !headers.includes(f));
    if (missing.length) {
      this.uploadErrors = [`Missing required column(s): ${missing.join(", ")}`];
      return;
    }

    const errors: string[] = [];
    this.newLookupNames = {};

    // row number = index + 2 (header row + 1-based)
    const employees = lines.slice(1).map((line, i) => this.parseRow(line, headers, i + 2, errors));

    this.parsedEmployees = employees;
    this.uploadErrors = errors;
    this.uploadWarnings = [];
  }

  /** Turns one CSV line into one employee object. Problems are added to `errors`. */
  private parseRow(line: string, headers: string[], rowNumber: number, errors: string[]): any {
    const values = parseCsvLine(line);
    const employee: any = {};

    // value of a helper column (e.g. "regionOrDivision") in this row
    const helperValue = (name: string) => {
      const col = headers.findIndex((h) => lastSegment(h) === name);
      return col >= 0 ? (values[col] ?? "").trim() : "";
    };

    // Combined HR-sheet columns: "Region/Division" and "Department/Branch"
    const parentRaw = helperValue("regionOrDivision");
    const unitRaw = helperValue("departmentOrBranch");
    let unitField: string | null = null;
    if (parentRaw) {
      const parentField = this.classifyParent(parentRaw);
      this.registerNew(parentField, parentRaw); // created too if it does not exist yet
      unitField = parentField === "divisionId" ? "departmentId" : "branchId";
    }

    // Older separate columns still work
    const regionRaw = helperValue("regionName");
    const divisionRaw = helperValue("divisionName");
    this.registerNew("regionId", regionRaw);
    this.registerNew("divisionId", divisionRaw);

    // Every normal cell
    headers.forEach((header, col) => {
      const raw = (values[col] ?? "").trim();
      if (raw !== "") { // skip empty cells so optional nested objects aren't created
        this.readCell(employee, header, raw, regionRaw, divisionRaw, rowNumber, errors);
      }
    });

    // The combined "Department/Branch" value becomes a department or a branch
    if (unitRaw) {
      if (!unitField) {
        errors.push(`Row ${rowNumber}: "${unitRaw}" needs a Region/Division in the same row.`);
      } else {
        this.applyLookup(employee, `assignments[0].${unitField}`, unitField, unitRaw, parentRaw, rowNumber, errors);
      }
    }

    REQUIRED_FIELDS.forEach((f) => {
      if (!employee[f]) {
        errors.push(`Row ${rowNumber}: "${f}" is required.`);
      }
    });

    return employee;
  }

  /** Reads one non-empty cell and stores it in the employee object. */
  private readCell(
    employee: any, header: string, raw: string,
    regionRaw: string, divisionRaw: string, rowNumber: number, errors: string[]
  ) {
    const field = lastSegment(header);
    const value = convertValue(header, raw);

    if (PARENT_COLUMNS.has(field)) {
      return; // helper columns, handled in parseRow
    }

    // names like "Associate Software Engineer" become IDs
    if (LOOKUP_FIELDS.has(field)) {
      const parent = field === "branchId" ? regionRaw : field === "departmentId" ? divisionRaw : "";
      this.applyLookup(employee, header, field, raw, parent, rowNumber, errors);
      return;
    }

    // an enum column (e.g. gender) that is still text = the word was not recognised
    if (ENUM_WORDS[field] && typeof value === "string") {
      errors.push(
        `Row ${rowNumber}: "${header}" has an unknown value "${raw}". Use: ${Object.keys(ENUM_WORDS[field]).join(", ")}.`
      );
      return;
    }

    if (DATE_FIELDS.has(field) && !ISO_DATE.test(value)) {
      errors.push(`Row ${rowNumber}: "${header}" has an invalid date "${raw}". Use yyyy-MM-dd or M/D/YYYY.`);
      return;
    }

    setDeep(employee, header, value);
  }

  /** Is a "Region/Division" value a region or a division? */
  private classifyParent(name: string): "regionId" | "divisionId" {
    if (this.findByName("divisionId", name)) {
      return "divisionId";
    }
    if (this.findByName("regionId", name)) {
      return "regionId";
    }
    return DIVISION_NAMES.has(name.trim().toLowerCase()) ? "divisionId" : "regionId";
  }

  /** Converts a name (or ID) to an ID, or remembers it as NEW (with its parent) so it is created on upload. */
  private applyLookup(
    employee: any, path: string, field: string, raw: string, parentRaw: string,
    rowNumber: number, errors: string[]
  ) {
    let value = this.resolveLookup(field, raw, parentRaw);

    if (!value) {
      const needsParent = !!this.parentFieldOf(field);
      if (needsParent && !parentRaw) {
        errors.push(
          `Row ${rowNumber}: new ${field === "branchId" ? "branch" : "department"} "${raw}" needs a Region/Division.`
        );
        return;
      }
      // a branch / department is identified by its name AND its parent ("Coopmart" in Palawan is not "Coopmart" in Bicol)
      const composite = needsParent ? `${raw}${SEP}${parentRaw}` : raw;
      value = this.rememberNew(field, composite.toLowerCase(), composite);
    }
    setDeep(employee, path, value);
  }

  // ===========================================================================
  // BULK UPLOAD: sending to the API
  // ===========================================================================

  uploadCsv() {
    if (!this.parsedEmployees.length || this.isUploading) {
      return;
    }

    this.isUploading = true;
    this.uploadErrors = [];

    // 1) create any new positions/departments/..., 2) send the employees with their IDs
    this.createMissingLookups()
      .pipe(
        switchMap((resolved) => {
          const payload = { employees: this.withResolvedIds(resolved) };
          console.log("Bulk upload payload:", JSON.stringify(payload, null, 2));

          return this.employeesService.createBulkEmployees(payload).pipe(
            catchError((err) => {
              console.error("Bulk employees request failed:", err);
              const where = err?.url ? ` (${err.url})` : "";
              return throwError(new Error(`Saving employees failed${where}: ${extractErrors(err).join("; ")}`));
            })
          );
        })
      )
      .subscribe({
        next: () => {
          this.allRows = [];
          this.resetUploadState(); // clears pendingRows, isPreviewing, selectedFile, etc.
          this.setPage({ offset: 0 }); // table now shows the empty list
          this.uploadSuccess = true;
          setTimeout(() => (this.uploadSuccess = false), 4000);
        },
        error: (err) => {
          this.isUploading = false;
          console.error("Bulk upload failed:", err);
          this.uploadErrors = extractErrors(err); // shown in the banner
          setTimeout(() => feather.replace());
        },
      });
  }

  // ===========================================================================
  // CSV TEMPLATE DOWNLOAD
  // ===========================================================================

  downloadTemplate() {
    const csv = TEMPLATE_HEADERS.join(",") + "\n";
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "employee-bulk-upload-template.csv";
    a.click();
    URL.revokeObjectURL(url);
  }
}
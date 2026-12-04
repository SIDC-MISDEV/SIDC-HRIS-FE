import { Component, OnInit, ViewEncapsulation } from "@angular/core";
import { FormBuilder, FormGroup } from "@angular/forms";
import { NgbModal } from "@ng-bootstrap/ng-bootstrap";
import { ColumnMode, SelectionType } from "@swimlane/ngx-datatable";
import * as feather from "feather-icons";
import { EmployeesService } from "app/api/sidc-hris-services/employees-information-api";

// Fields that must be converted from CSV text to the right JSON type
const NUMBER_FIELDS = new Set([
  "gender", "civilStatus", "employmentStatus", "addressType", "level",
  "yearStarted", "yearGraduated", "basicSalary", "currentDailyRate",
  "promotionalAllowance", "incentiveAllowance", "hazardPay",
]);
const BOOLEAN_FIELDS = new Set([
  "isActive", "isCurrent", "isGraduate", "isBeneficiary", "isPrimary",
]);
// Date fields are normalized to yyyy-MM-dd (Excel saves them as M/D/YYYY)
const DATE_FIELDS = new Set([
  "dateOfBirth", "dateHired", "startDateAgencyEmployment",
  "startDateProbationaryEmployment", "startDateRegularEmployment",
  "effectiveFrom", "effectiveTo",
]);
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;
const REQUIRED_FIELDS = ["employeeNumber", "firstName", "lastName"];

// Headers for the downloadable template (nested fields use dot/bracket paths)
const TEMPLATE_HEADERS = [
  "employeeNumber", "firstName", "middleName", "lastName", "suffix",
  "dateOfBirth", "livingGeneration", "birthplace", "gender", "civilStatus",
  "nationality", "religion", "bloodType", "memberCode",
  "contactNumberOne", "contactNumberTwo", "email",
  "mothersMaidenName", "fathersName", "photoUrl",
  "dateHired", "startDateAgencyEmployment", "startDateProbationaryEmployment",
  "startDateRegularEmployment", "isActive",
  "governmentIds.sssNumber", "governmentIds.pagIbigNumber",
  "governmentIds.philHealthNumber", "governmentIds.tinNumber",
  "governmentIds.healthCardNumber",
  "assignments[0].positionId", "assignments[0].departmentId",
  "assignments[0].branchId", "assignments[0].strategicGroupId",
  "assignments[0].employmentStatus", "assignments[0].contractDuration",
  "assignments[0].effectiveFrom", "assignments[0].effectiveTo",
  "assignments[0].isCurrent",
  "educations[0].level", "educations[0].schoolName", "educations[0].courseProgram",
  "educations[0].yearStarted", "educations[0].yearGraduated",
  "educations[0].isGraduate", "educations[0].honors",
  "dependents[0].name", "dependents[0].relationship", "dependents[0].gender",
  "dependents[0].dateOfBirth", "dependents[0].isBeneficiary",
  "addresses[0].addressType", "addresses[0].street", "addresses[0].barangay",
  "addresses[0].city", "addresses[0].province", "addresses[0].zipCode",
  "emergencyContacts[0].name", "emergencyContacts[0].relationship",
  "emergencyContacts[0].contactNumber", "emergencyContacts[0].address",
  "emergencyContacts[0].isPrimary",
  "compensations[0].basicSalary", "compensations[0].currentDailyRate",
  "compensations[0].promotionalAllowance", "compensations[0].incentiveAllowance",
  "compensations[0].hazardPay", "compensations[0].regionGoverningWageRate",
  "compensations[0].incomeClassification",
];

@Component({
  selector: "app-employee",
  templateUrl: "./employee.component.html",
  styleUrls: ["./employee.component.scss"],
  encapsulation: ViewEncapsulation.None,
})
export class EmployeeComponent implements OnInit {
  public contentHeader: object;
  public ColumnMode = ColumnMode;
  public SelectionType = SelectionType;
  public rows = [];
  public filterEmployeeForm!: FormGroup;
  public isEmployeeInfoVisible: boolean = true;
  public page = {
    pageNumber: 0,
    size: 10,
    totalCount: undefined,
    totalPages: undefined,
  };

  // Bulk upload state
  public selectedFile: File | null = null;
  public parsedEmployees: any[] = [];
  public uploadErrors: string[] = [];
  public isUploading = false;

  constructor(
    private formBuilder: FormBuilder,
    private modalService: NgbModal,
    private employeesService: EmployeesService
  ) {}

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

    this.setPage({ offset: 0 });
  }

  ngAfterViewChecked() {
    feather.replace();
  }

  toggleEmployeeInfoVisibility() {
    this.isEmployeeInfoVisible = !this.isEmployeeInfoVisible;
    setTimeout(() => feather.replace());
  }

  setPage(pageInfo) {
    this.page.pageNumber = pageInfo.offset;
    const staticResponse = {
      data: [
        { id: 1, employeeCode: "SIDC3422", firstName: "Lance Chester", lastName: "Malaluan", jobTitle: "ASE", status: "Regular", department: "MIS", immediateSuperior: "Magnaye, Jeffrey" },
        { id: 2, employeeCode: "SIDC3422", firstName: "Geraldine", lastName: "Candelaria", jobTitle: "ASE", status: "Regular", department: "MIS", immediateSuperior: "Lopez, Justine Joy" },
        { id: 3, employeeCode: "SIDC3422", firstName: "Jonelle Ervyn", lastName: "Mesa", jobTitle: "ASE", status: "Regular", department: "MIS", immediateSuperior: "De Gracia, Ricardo" },
      ],
      page: 1,
      totalCount: 3,
    };
    this.rows = staticResponse.data;
    this.page.pageNumber = staticResponse.page - 1;
    this.page.totalCount = staticResponse.totalCount;
  }

  // ---------------- Bulk upload ----------------

  openBulkUploadModal(modal) {
    this.resetUploadState();
    this.modalService.open(modal, { centered: true, backdrop: "static" });
    setTimeout(() => feather.replace());
  }

  private resetUploadState() {
    this.selectedFile = null;
    this.parsedEmployees = [];
    this.uploadErrors = [];
    this.isUploading = false;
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
      setTimeout(() => feather.replace());
    };
    reader.onerror = () => (this.uploadErrors = ["Failed to read the file."]);
    reader.readAsText(file);

    input.value = ""; // allow re-selecting the same file
  }

  private processCsv(csvText: string) {
    const lines = csvText
      .replace(/^\uFEFF/, "") // strip BOM (Excel)
      .split(/\r?\n/)
      .filter((l) => l.trim().length > 0);

    if (lines.length < 2) {
      this.uploadErrors = ["The CSV file is empty or has no data rows."];
      return;
    }

    const headers = this.parseCsvLine(lines[0]).map((h) => h.trim());
    const missing = REQUIRED_FIELDS.filter((f) => !headers.includes(f));
    if (missing.length) {
      this.uploadErrors = [`Missing required column(s): ${missing.join(", ")}`];
      return;
    }

    const employees: any[] = [];
    const errors: string[] = [];

    lines.slice(1).forEach((line, i) => {
      const values = this.parseCsvLine(line);
      const employee: any = {};
      const rowNumber = i + 2; // +2 = header row + 1-based index

      headers.forEach((header, col) => {
        const raw = (values[col] ?? "").trim();
        if (raw === "") {
          return; // skip empty cells so optional nested objects aren't created
        }

        const value = this.convertValue(header, raw);
        const field = this.lastSegment(header);

        if (DATE_FIELDS.has(field) && !ISO_DATE.test(value)) {
          errors.push(
            `Row ${rowNumber}: "${header}" has an invalid date "${raw}". Use yyyy-MM-dd or M/D/YYYY.`
          );
          return;
        }

        this.setDeep(employee, header, value);
      });

      REQUIRED_FIELDS.forEach((f) => {
        if (!employee[f]) {
          errors.push(`Row ${rowNumber}: "${f}" is required.`);
        }
      });

      employees.push(employee);
    });

    this.parsedEmployees = employees;
    this.uploadErrors = errors;
  }

  /** Splits one CSV line, respecting "quoted, values" and "" escapes. */
  private parseCsvLine(line: string): string[] {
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

  /** Last segment of a header path: "assignments[0].positionId" -> "positionId" */
  private lastSegment(header: string): string {
    return header.match(/[^.\[\]]+/g)?.pop() ?? header;
  }

  /** Converts text to date/number/boolean based on the last segment of the header path. */
  private convertValue(header: string, raw: string): any {
    const field = this.lastSegment(header);

    if (DATE_FIELDS.has(field)) {
      return this.normalizeDate(raw);
    }
    if (NUMBER_FIELDS.has(field)) {
      const n = Number(raw);
      return isNaN(n) ? raw : n;
    }
    if (BOOLEAN_FIELDS.has(field)) {
      return ["true", "1", "yes", "y"].includes(raw.toLowerCase());
    }
    return raw;
  }

  /** Accepts yyyy-MM-dd or M/D/YYYY (Excel) and returns yyyy-MM-dd. */
  private normalizeDate(raw: string): string {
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
      if (
        d.getFullYear() === year &&
        d.getMonth() === month - 1 &&
        d.getDate() === day
      ) {
        return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
      }
    }
    return raw; // left as-is so validation can flag it
  }

  /** setDeep(obj, "assignments[0].positionId", v) builds obj.assignments[0].positionId = v */
  private setDeep(target: any, path: string, value: any) {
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

  uploadCsv(modal) {
    if (!this.parsedEmployees.length || this.uploadErrors.length) {
      return;
    }

    const payload = { employees: this.parsedEmployees };
    console.log("Bulk upload payload:", JSON.stringify(payload, null, 2));

    this.isUploading = true;
    this.uploadErrors = [];

    this.employeesService.createBulkEmployees(payload).subscribe({
      next: () => {
        this.isUploading = false;
        modal.close();
        this.setPage({ offset: 0 }); // reload table
      },
      error: (err) => {
        this.isUploading = false;
        console.error("Bulk upload failed:", err);
        this.uploadErrors = this.extractErrors(err);
        setTimeout(() => feather.replace());
      },
    });
  }

  /** Turns an HttpErrorResponse into readable messages for the modal. */
  private extractErrors(err: any): string[] {
    const body = err?.error;
    const messages: string[] = [];

    // ASP.NET ValidationProblemDetails: { errors: { "Field": ["msg1", "msg2"] } }
    if (body?.errors && typeof body.errors === "object") {
      Object.keys(body.errors).forEach((field) => {
        const val = body.errors[field];
        (Array.isArray(val) ? val : [val]).forEach((m) =>
          messages.push(`${field}: ${m}`)
        );
      });
    }

    if (!messages.length) {
      if (typeof body === "string" && body) {
        messages.push(body);
      } else if (body?.message || body?.title || body?.detail) {
        messages.push(body.detail ?? body.message ?? body.title);
      } else if (err?.status === 404) {
        messages.push("Upload endpoint not found (404). Check the API URL.");
      } else if (err?.status === 0) {
        messages.push("Cannot reach the server. Check your connection or CORS settings.");
      } else {
        messages.push(`Upload failed (${err?.status ?? "unknown error"}).`);
      }
    }
    return messages;
  }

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
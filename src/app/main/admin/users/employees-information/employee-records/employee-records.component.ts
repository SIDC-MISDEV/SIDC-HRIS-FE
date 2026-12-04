import { formatDate } from '@angular/common';
import { Component, HostListener, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin, Observable, of } from 'rxjs';
import { catchError } from 'rxjs/operators';
import {
  EmployeeAddressesService,
  EmployeeAssignmentsService,
  EmployeeCompensationsService,
  EmployeeEmergencyContactsService,
  EmployeeGovernmentIdsService,
  EmployeesService
} from 'app/api/sidc-hris-services/employees-information-api';
import {
  DisciplinaryActionsService,
  EmployeeDisciplinaryCasesService,
  EmployeePerformanceEvaluationsService,
  EmployeeTrainingParticipantsService
} from 'app/api/sidc-hris-services/employee-development-records-api';

/* =========================================================
   LISTS (TODO: confirm numbers with your backend enums)
   ========================================================= */
const GENDERS = [
  { value: 1, label: 'Male' },
  { value: 2, label: 'Female' }
];

const CIVIL_STATUSES = [
  { value: 1, label: 'Single' },
  { value: 2, label: 'Married' },
  { value: 3, label: 'Widowed' },
  { value: 4, label: 'Separated' },
  { value: 5, label: 'Annulled' }
];

const EMPLOYMENT_STATUSES = [
  { value: 1, label: 'Agency' },
  { value: 2, label: 'Probationary' },
  { value: 3, label: 'Contractual' },
  { value: 4, label: 'Regular1' },
  { value: 5, label: 'Regular2' },
  { value: 6, label: 'Regular3' }
];

const MOVEMENT_TYPES = [
  { value: 1, label: 'Hire' },
  { value: 2, label: 'Promotion' },
  { value: 3, label: 'Transfer' },
  { value: 4, label: 'Lateral' },
  { value: 5, label: 'Demotion' },
  { value: 6, label: 'Separation' }
];

const ADDRESS_PRESENT = 1;
const ADDRESS_PERMANENT = 2;

// hasCourse = false -> the Course column shows "-"
const EDUCATION_ROWS = [
  { label: 'Pre-Elementary',            level: 1,  hasCourse: false },
  { label: 'Elementary',                level: 2,  hasCourse: false },
  { label: 'Highschool (BEC)',          level: 3,  hasCourse: false },
  { label: 'Junior High School (K-12)', level: 4,  hasCourse: false },
  { label: 'Senior Highschool (K-12)',  level: 5,  hasCourse: false },
  { label: 'Vocational / Technical',    level: 6,  hasCourse: true },
  { label: 'Associate Degree',          level: 7,  hasCourse: true },
  { label: "Bachelor's Degree",         level: 8,  hasCourse: true },
  { label: "Master's Degree",           level: 9,  hasCourse: true },
  { label: 'Doctorate Degree',          level: 10, hasCourse: true },
  { label: 'Postdoctoral',              level: 11, hasCourse: true }
];

const TABLE_TITLES: any = {
  movement: 'Employee Movement (Personnel Action) History',
  training: 'Learning and Development Activities Attended',
  disciplinary: 'Summary of Disciplinary Action Received'
};

const PAGE_SIZE = 1000;

interface EditField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'email' | 'select';
  options?: { value: any; label: string }[];
  full?: boolean;
  required?: boolean;
}

const toOptions = (list: { value: number; label: string }[]) => list;

// addresses are split into 5 inputs each
const addressFields = (prefix: string, title: string): EditField[] => [
  { key: prefix + 'Street',   label: title + ' - Street',   type: 'text', full: true },
  { key: prefix + 'Barangay', label: title + ' - Barangay', type: 'text' },
  { key: prefix + 'City',     label: title + ' - City',     type: 'text' },
  { key: prefix + 'Province', label: title + ' - Province', type: 'text' },
  { key: prefix + 'ZipCode',  label: title + ' - Zip Code', type: 'text' }
];

@Component({
  selector: 'app-employee-records',
  templateUrl: './employee-records.component.html',
  styleUrls: ['./employee-records.component.scss']
})
export class EmployeeRecordsComponent implements OnInit {

  /* =========================================================
     VARIABLES
     ========================================================= */
  activeTab = 'overview';
  employeeNumber = '';
  employee: any = null;
  loading = false;
  errorMessage = '';

  navItems = [
    { key: 'overview',     label: 'Overview',               icon: 'icon-user' },
    { key: 'personal',     label: 'Personal Information',   icon: 'icon-id-card' },
    { key: 'education',    label: 'Educational Background', icon: 'icon-book' },
    { key: 'movement',     label: 'Movement History',       icon: 'icon-movement' },
    { key: 'training',     label: 'Training Records',       icon: 'icon-training' },
    { key: 'performance',  label: 'Performance Records',    icon: 'icon-chart' },
    { key: 'disciplinary', label: 'Disciplinary Records',   icon: 'icon-gavel' }
  ];

  movementRows: any[] = [];
  trainingRows: any[] = [];
  disciplinaryRows: any[] = [];
  evaluations: any[] = [];
  chart: any = this.makeChart([]);

  // Table menu
  openMenu: string | null = null;
  expandedKey: string | null = null;

  // Edit modal
  editModal: { key: string; title: string; fields: EditField[] } | null = null;
  form: any = {};
  saving = false;
  saveError = '';

  constructor(
    private route: ActivatedRoute,
    private router: Router,
    private employeesService: EmployeesService,
    private trainingService: EmployeeTrainingParticipantsService,
    private performanceService: EmployeePerformanceEvaluationsService,
    private casesService: EmployeeDisciplinaryCasesService,
    private actionsService: DisciplinaryActionsService,
    private compensationsService: EmployeeCompensationsService,
    private assignmentsService: EmployeeAssignmentsService,
    private addressesService: EmployeeAddressesService,
    private emergencyService: EmployeeEmergencyContactsService,
    private governmentIdsService: EmployeeGovernmentIdsService
  ) { }

  /* =========================================================
     START
     ========================================================= */
  ngOnInit(): void {
    this.employeeNumber = this.route.snapshot.paramMap.get('employeeNumber') || '';

    const tab = this.route.snapshot.queryParamMap.get('tab');
    if (this.navItems.some(n => n.key === tab)) {
      this.activeTab = tab as string;
    }

    this.loadEmployee();
  }

  loadEmployee(): void {
    if (!this.employeeNumber) {
      this.errorMessage = 'No employee number provided.';
      return;
    }

    this.loading = true;
    this.errorMessage = '';

    this.employeesService.getEmployeesByEmployeeNumber(this.employeeNumber).subscribe({
      next: (res: any) => {
        this.loading = false;
        this.employee = res;
        this.movementRows = this.makeMovementRows(res.assignments || []);
        this.loadTrainings();
        this.loadPerformance();
        this.loadDisciplinary();
      },
      error: err => {
        this.loading = false;
        console.error('Failed to load employee', err);
        this.errorMessage = 'Unable to load employee record. Please try again.';
        this.employee = null;
      }
    });
  }

  selectTab(item: any): void {
    this.activeTab = item.key;
    this.expandedKey = null;
    this.openMenu = null;
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab: item.key },
      queryParamsHandling: 'merge'
    });
  }

  /* =========================================================
     PROFILE + OVERVIEW
     ========================================================= */
  get fullName(): string {
    const e = this.employee;
    if (!e) { return ''; }
    const middle = e.middleName ? e.middleName.charAt(0) + '.' : '';
    return [e.firstName, middle, e.lastName, e.suffix].filter(p => p).join(' ');
  }

  get photoSrc(): string {
    return (this.employee && this.employee.photoUrl) || 'assets/images/avatar-placeholder.png';
  }

  get currentAssignment(): any {
    const list = (this.employee && this.employee.assignments) || [];
    return list.find((a: any) => a.isCurrent) || list[0] || null;
  }

  get employmentStatusLabel(): string {
    const a = this.currentAssignment;
    return a ? this.findLabel(EMPLOYMENT_STATUSES, a.employmentStatus) : '';
  }

  get workAddress(): string {
    // TODO: use the address type that means "work"
    const list = (this.employee && this.employee.addresses) || [];
    return list[0] ? this.joinAddress(list[0], true) : '';
  }

  get probationaryTenure(): string {
    const e = this.employee;
    if (!e) { return '0.00'; }
    return this.tenureYears(e.startDateProbationaryEmployment, e.startDateRegularEmployment || e.endDate);
  }

  get regularTenure(): string {
    const e = this.employee;
    if (!e) { return '0.00'; }
    return this.tenureYears(e.startDateRegularEmployment, e.endDate);
  }

  get compensation(): any {
    const list = (this.employee && this.employee.compensations) || [];
    return list[0] || null;
  }

  // Quick action cards (not built yet)
  openJobDescription(): void { }
  openKpi(): void { }
  openCompetency(): void { }

  /* =========================================================
     PERSONAL INFORMATION
     ========================================================= */
  get age(): string {
    if (!this.employee || !this.employee.dateOfBirth) { return ''; }

    const birth = new Date(this.employee.dateOfBirth);
    const today = new Date();
    let years = today.getFullYear() - birth.getFullYear();

    const monthDiff = today.getMonth() - birth.getMonth();
    if (monthDiff < 0 || (monthDiff === 0 && today.getDate() < birth.getDate())) {
      years--;
    }
    return years + ' years old';
  }

  get qualifiedDependents(): number {
    return ((this.employee && this.employee.dependents) || []).length;
  }

  get presentAddress(): string {
    return this.addressText(ADDRESS_PRESENT);
  }

  get permanentAddress(): string {
    return this.addressText(ADDRESS_PERMANENT);
  }

  get emergencyContact(): any {
    const list = (this.employee && this.employee.emergencyContacts) || [];
    return list.find((c: any) => c.isPrimary) || list[0] || null;
  }

  genderLabel(value: number): string {
    return this.findLabel(GENDERS, value);
  }

  civilStatusLabel(value: number): string {
    return this.findLabel(CIVIL_STATUSES, value);
  }

  /* =========================================================
     EDUCATION
     ========================================================= */
  get educationTable(): any[] {
    const records = (this.employee && this.employee.educations) || [];

    return EDUCATION_ROWS.map(row => {
      const ed = records.find((r: any) => r.level === row.level);
      const noCourse = row.hasCourse ? 'n/a' : '-';

      return {
        level: row.label,
        school: (ed && ed.schoolName) || 'n/a',
        address: 'n/a', // not in the API yet
        years: ed ? ed.yearStarted + ' to ' + (ed.yearGraduated || 'Present') : 'n/a',
        course: (ed && ed.courseProgram) || noCourse
      };
    });
  }

  /* =========================================================
     MOVEMENT HISTORY (each row compares an assignment with the one before it)
     ========================================================= */
  private makeMovementRows(assignments: any[]): any[] {
    const sorted = [...assignments].sort((a, b) => this.time(a.effectiveFrom) - this.time(b.effectiveFrom));

    return sorted.map((now, i) => {
      const before = i > 0 ? sorted[i - 1] : null;
      return {
        description: this.findLabel(MOVEMENT_TYPES, now.movementType) || '-',
        startDate: now.effectiveFrom,
        positionFrom: (before && before.positionName) || '-',
        positionTo: now.positionName || '-',
        divisionFrom: (before && before.branchName) || '-',
        divisionTo: now.branchName || '-',
        departmentFrom: (before && before.departmentName) || '-',
        departmentTo: now.departmentName || '-'
      };
    });
  }

  /* =========================================================
     TRAINING
     ========================================================= */
  private loadTrainings(): void {
    // TODO: ask the backend for an employeeId filter. For now we filter here.
    this.trainingService.getAllEmployeeTrainingParticipants(1, PAGE_SIZE).subscribe({
      next: (res: any) => {
        this.trainingRows = ((res && res.items) || [])
          .filter((p: any) => p.employeeId === this.employee.id)
          .map((p: any) => ({
            title: p.courseTitle || '-',
            date: p.startDate,
            venue: p.venue || '-'
          }))
          .sort((a: any, b: any) => this.time(a.date) - this.time(b.date));
      },
      error: err => {
        console.error('Failed to load trainings', err);
        this.trainingRows = [];
      }
    });
  }

  /* =========================================================
     PERFORMANCE
     ========================================================= */
  private loadPerformance(): void {
    this.performanceService
      .getAllEmployeePerformanceEvaluations(1, PAGE_SIZE, this.employee.id)
      .subscribe({
        next: (res: any) => {
          const list = ((res && res.items) || [])
            .filter((e: any) => typeof e.periodYear === 'number')
            .sort((a: any, b: any) => a.periodYear - b.periodYear);

          this.evaluations = list.map((e: any) => ({
            year: e.periodYear,
            pdfUrl: e.documentUrl || null
          }));

          const ratings = list
            .filter((e: any) => typeof e.overallRating === 'number')
            .map((e: any) => {
              const job = this.jobInYear(e.periodYear);
              return {
                year: e.periodYear,
                rating: e.overallRating,
                position: (job && job.positionName) || '',
                department: (job && job.departmentName) || ''
              };
            });
          this.chart = this.makeChart(ratings);
        },
        error: err => {
          console.error('Failed to load performance evaluations', err);
          this.evaluations = [];
          this.chart = this.makeChart([]);
        }
      });
  }

  openEvaluation(ev: any): void {
    if (ev.pdfUrl) {
      window.open(ev.pdfUrl, '_blank');
    }
  }

  // The latest job that started on or before the end of that year
  private jobInYear(year: number): any {
    const endOfYear = new Date(year, 11, 31).getTime();
    const jobs = ((this.employee.assignments || []) as any[])
      .filter(a => this.time(a.effectiveFrom) <= endOfYear)
      .sort((a, b) => this.time(b.effectiveFrom) - this.time(a.effectiveFrom));
    return jobs[0] || null;
  }

  // Works out where to draw the line chart (no chart library)
  private makeChart(ratings: any[]): any {
    const left = 60, right = 740, top = 30, bottom = 200;
    const chart = { left, right, bottom, ticks: [] as any[], points: [] as any[], polyline: '' };
    if (ratings.length === 0) { return chart; }

    const values = ratings.map(r => r.rating);
    const yMin = Math.min(4, Math.floor(Math.min(...values)));
    const yMax = Math.max(4.8, Math.ceil(Math.max(...values) * 5) / 5);
    const yOf = (v: number) => bottom - ((v - yMin) / (yMax - yMin)) * (bottom - top);

    // Grid line every 0.2
    const steps = Math.round((yMax - yMin) / 0.2);
    for (let i = 0; i <= steps; i++) {
      const v = yMin + i * 0.2;
      chart.ticks.push({ y: yOf(v), label: Number.isInteger(v) ? String(v) : v.toFixed(1) });
    }

    // One dot per rating, spread evenly
    const slot = (right - left) / ratings.length;
    ratings.forEach((r, i) => {
      chart.points.push({
        x: left + slot * (i + 0.5),
        y: yOf(r.rating),
        rating: r.rating.toFixed(1),
        lines: [String(r.year), ...this.splitText(r.position, 18), ...this.splitText(r.department, 18)]
      });
    });
    chart.polyline = chart.points.map(p => p.x + ',' + p.y).join(' ');

    return chart;
  }

  // Cuts long text into short lines
  private splitText(text: string, max: number): string[] {
    const lines: string[] = [];
    let line = '';
    for (const word of text.split(' ')) {
      if (line && (line + ' ' + word).length > max) {
        lines.push(line);
        line = word;
      } else {
        line = line ? line + ' ' + word : word;
      }
    }
    if (line) { lines.push(line); }
    return lines;
  }

  /* =========================================================
     DISCIPLINARY (cases = date/policy/description, actions = sanction)
     ========================================================= */
  private loadDisciplinary(): void {
    const id = this.employee.id;

    // If one request fails, we use an empty result for it
    forkJoin({
      cases: this.casesService.getAllEmployeeDisciplinaryCases(1, PAGE_SIZE, id).pipe(catchError(() => of(null))),
      actions: this.actionsService.getAllDisciplinaryActions(1, PAGE_SIZE, undefined, id).pipe(catchError(() => of(null)))
    }).subscribe((res: any) => {
      const cases = (res.cases && res.cases.items) || [];
      const actions = (res.actions && res.actions.items) || [];

      this.disciplinaryRows = cases
        .map((c: any) => ({
          date: c.incidentDate,
          policy: c.policyViolated || '-',
          description: c.description || '-',
          sanction: actions
            .filter((a: any) => a.disciplinaryCaseId === c.id && a.sanction)
            .map((a: any) => a.sanction)
            .join(', ') || '-'
        }))
        .sort((a: any, b: any) => this.time(a.date) - this.time(b.date));
    });
  }

  /* =========================================================
     TABLE MENU: EXPAND / DOWNLOAD / PRINT
     ========================================================= */
  toggleMenu(key: string, event: Event): void {
    event.stopPropagation();
    this.openMenu = this.openMenu === key ? null : key;
  }

  expand(key: string): void {
    this.expandedKey = this.expandedKey === key ? null : key;
    this.openMenu = null;
  }

  // Saves the table as a CSV file
  download(key: string): void {
    const data = this.getExportData(key);

    const csv = [data.headers, ...data.rows]
      .map(row => row.map(cell => '"' + String(cell || '').replace(/"/g, '""') + '"').join(','))
      .join('\r\n');

    const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = (this.employeeNumber || 'employee') + '-' + key + '.csv';
    link.click();

    URL.revokeObjectURL(url);
    this.openMenu = null;
  }

  // Prints only the table, in a new window
  print(key: string): void {
    this.openMenu = null;

    const table = document.getElementById('tbl-' + key);
    if (!table) { return; }

    const w = window.open('', '_blank', 'width=1000,height=700');
    if (!w) { return; }

    const title = TABLE_TITLES[key];
    w.document.write(
      '<!DOCTYPE html><html><head><title>' + title + '</title>' +
      '<style>' +
      'body { font-family: Arial, sans-serif; padding: 16px; }' +
      'h2 { text-align: center; }' +
      'table { width: 100%; border-collapse: collapse; font-size: 12px; text-align: center; }' +
      'th, td { border: 1px solid #999; padding: 6px; }' +
      'th { background: #eee; text-transform: uppercase; }' +
      '</style></head>' +
      '<body><h2>' + title + '</h2>' + table.outerHTML + '</body></html>'
    );
    w.document.close();
    w.focus();
    w.print();
    w.close();
  }

  private getExportData(key: string): { headers: string[]; rows: string[][] } {
    if (key === 'movement') {
      return {
        headers: ['Description', 'Start Date', 'Position From', 'Position To',
                  'Division From', 'Division To', 'Department From', 'Department To'],
        rows: this.movementRows.map(r => [
          r.description, this.formatDateText(r.startDate, 'dd-MMM-yyyy'),
          r.positionFrom, r.positionTo, r.divisionFrom, r.divisionTo,
          r.departmentFrom, r.departmentTo
        ])
      };
    }

    if (key === 'training') {
      return {
        headers: ['Title of Training', 'Date', 'Venue'],
        rows: this.trainingRows.map(r => [r.title, this.formatDateText(r.date, 'MMMM dd, yyyy'), r.venue])
      };
    }

    return {
      headers: ['Date', 'Policy Violated', 'Brief Description', 'Sanction'],
      rows: this.disciplinaryRows.map(r => [
        this.formatDateText(r.date, 'd-MMM-yyyy'), r.policy, r.description, r.sanction
      ])
    };
  }

  // Click anywhere closes the menu
  @HostListener('document:click')
  closeMenu(): void {
    this.openMenu = null;
  }

  // Esc closes the menu, the expanded table and the edit modal
  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.openMenu = null;
    this.expandedKey = null;
    this.closeEdit();
  }

  /* =========================================================
     EDIT MODAL
     ========================================================= */
  private openEdit(key: string, title: string, fields: EditField[], values: any): void {
    this.form = { ...values };
    this.saveError = '';
    this.saving = false;
    this.editModal = { key, title, fields };
  }

  closeEdit(): void {
    if (this.saving) { return; }
    this.editModal = null;
  }

  saveEdit(): void {
    if (!this.editModal || !this.employee) { return; }

    if (this.editModal.key === 'jobSummary') {
      const a = this.currentAssignment;
      const statusChanged = !!a && this.form.employmentStatus !== a.employmentStatus;
      const needsMovement = !!a && (statusChanged || !a.movementType);
  
      if (needsMovement && !this.form.movementType) {
        this.saveError = 'Please select a Movement Type when changing the employment status.';
        return;
      }
    }

    const request = this.buildRequest(this.editModal.key);
    if (!request) { this.editModal = null; return; }

    this.saving = true;
    this.saveError = '';

    request.subscribe({
      next: () => {
        this.saving = false;
        this.editModal = null;
        this.loadEmployee();            // reload so every card shows the new data
      },
      error: err => {
        this.saving = false;
        console.error('Save failed', err);
        this.saveError = (err && err.error && (err.error.message || err.error.title)) || 'Unable to save. Please try again.';
      }
    });
  }

  /* ---------- 1. JOB SUMMARY ---------- */
  openEditJobSummary(): void {
    const e = this.employee, a = this.currentAssignment || {};
    this.openEdit('jobSummary', 'Edit Job Summary', [
      { key: 'employmentStatus', label: 'Employment Status', type: 'select', options: toOptions(EMPLOYMENT_STATUSES) },
      { key: 'movementType', label: 'Movement Type (required when changing status)', type: 'select', options: toOptions(MOVEMENT_TYPES) },
      { key: 'dateHired', label: 'Date Hired', type: 'date' },
      { key: 'startDateAgencyEmployment', label: 'Start Date of Agency Employment', type: 'date' },
      { key: 'startDateProbationaryEmployment', label: 'Start Date of Probationary Employment', type: 'date' },
      { key: 'startDateRegularEmployment', label: 'Start Date of Regular Employment', type: 'date' },
      // Position / Department / Branch / Strategic Group need dropdowns of IDs
      // (positionId, departmentId...). Add them once you have those lookup services.
    ], {
      employmentStatus: a.employmentStatus ?? null,
      movementType: a.movementType || null,
      dateHired: this.dateInput(e.dateHired),
      startDateAgencyEmployment: this.dateInput(e.startDateAgencyEmployment),
      startDateProbationaryEmployment: this.dateInput(e.startDateProbationaryEmployment),
      startDateRegularEmployment: this.dateInput(e.startDateRegularEmployment)
    });
  }

  /* ---------- 2. COMPENSATION ---------- */
  openEditCompensation(): void {
    const c = this.compensation || {};
    this.openEdit('compensation', 'Edit Rank and Compensation', [
      { key: 'basicSalary', label: 'Basic Salary', type: 'number' },
      { key: 'promotionalAllowance', label: 'Promotional Allowance', type: 'number' },
      { key: 'incentiveAllowance', label: 'Incentive Allowance', type: 'number' },
      { key: 'hazardPay', label: 'Hazard Pay', type: 'number' },
      { key: 'regionGoverningWageRate', label: 'Region Governing Wage Rate', type: 'text' }
    ], {
      basicSalary: c.basicSalary ?? null,
      promotionalAllowance: c.promotionalAllowance ?? null,
      incentiveAllowance: c.incentiveAllowance ?? null,
      hazardPay: c.hazardPay ?? null,
      regionGoverningWageRate: c.regionGoverningWageRate ?? ''
    });
  }

  /* ---------- 3. PERSONAL DETAILS (religion is not in the update API) ---------- */
  openEditPersonalDetails(): void {
    const e = this.employee;
    this.openEdit('personal', 'Edit Personal Details', [
      { key: 'gender', label: 'Sex', type: 'select', options: toOptions(GENDERS) },
      { key: 'dateOfBirth', label: 'Birthday', type: 'date' },
      { key: 'civilStatus', label: 'Civil Status', type: 'select', options: toOptions(CIVIL_STATUSES) },
      { key: 'birthplace', label: 'Birthplace', type: 'text', full: true },
      { key: 'mothersMaidenName', label: "Mother's Maiden Name", type: 'text', full: true },
      { key: 'nationality', label: 'Nationality', type: 'text' }
    ], {
      gender: e.gender ?? null,
      dateOfBirth: this.dateInput(e.dateOfBirth),
      civilStatus: e.civilStatus ?? null,
      birthplace: e.birthplace ?? '',
      mothersMaidenName: e.mothersMaidenName ?? '',
      nationality: e.nationality ?? ''
    });
  }

  /* ---------- 4. ADDRESS + CONTACT ---------- */
  openEditAddressContact(): void {
    const e = this.employee;
    const pres = this.addressOf(ADDRESS_PRESENT) || {};
    const perm = this.addressOf(ADDRESS_PERMANENT) || {};

    this.openEdit('contact', 'Edit Address and Contact Details', [
      ...addressFields('present', 'Present'),
      ...addressFields('permanent', 'Permanent'),
      { key: 'contactNumberOne', label: 'Contact No. 1', type: 'text' },
      { key: 'contactNumberTwo', label: 'Contact No. 2', type: 'text' },
      { key: 'email', label: 'E-mail Address', type: 'email', full: true }
    ], {
      presentStreet: pres.street ?? '',   presentBarangay: pres.barangay ?? '',
      presentCity: pres.city ?? '',       presentProvince: pres.province ?? '',
      presentZipCode: pres.zipCode ?? '',
      permanentStreet: perm.street ?? '', permanentBarangay: perm.barangay ?? '',
      permanentCity: perm.city ?? '',     permanentProvince: perm.province ?? '',
      permanentZipCode: perm.zipCode ?? '',
      contactNumberOne: e.contactNumberOne ?? '',
      contactNumberTwo: e.contactNumberTwo ?? '',
      email: e.email ?? ''
    });
  }

  /* ---------- 5. EMERGENCY CONTACT ---------- */
  openEditEmergencyContact(): void {
    const c = this.emergencyContact || {};
    this.openEdit('emergency', 'Edit Emergency Contact Details', [
      { key: 'name', label: 'Emergency Contact Person', type: 'text', full: true },
      { key: 'relationship', label: 'Relationship', type: 'text' },
      { key: 'contactNumber', label: 'Phone Number', type: 'text' },
      { key: 'address', label: 'Address', type: 'text', full: true }
    ], {
      name: c.name ?? '', relationship: c.relationship ?? '',
      contactNumber: c.contactNumber ?? '', address: c.address ?? ''
    });
  }

  /* ---------- 6. GOVERNMENT IDs ---------- */
  openEditGovernmentId(): void {
    const g = (this.employee && this.employee.governmentIds) || {};
    this.openEdit('government', 'Edit Government Membership Information', [
      { key: 'sssNumber', label: 'Social Security', type: 'text' },
      { key: 'pagIbigNumber', label: 'Pag-Ibig Fund', type: 'text' },
      { key: 'philHealthNumber', label: 'Philhealth', type: 'text' },
      { key: 'tinNumber', label: 'Tin (BIR) Number', type: 'text' },
      { key: 'healthCardNumber', label: 'Health Card Number', type: 'text' }
    ], {
      sssNumber: g.sssNumber ?? '', pagIbigNumber: g.pagIbigNumber ?? '',
      philHealthNumber: g.philHealthNumber ?? '', tinNumber: g.tinNumber ?? '',
      healthCardNumber: g.healthCardNumber ?? ''
    });
  }

  // Not built yet - education is left untouched on purpose
  openEditEducation(): void { }
  openEditMovement(): void { }
  openEditTraining(): void { }
  openEditDisciplinary(): void { }

  /* =========================================================
     SAVE: decides which update endpoint(s) to call
     ========================================================= */
  private buildRequest(key: string): Observable<any> | null {
    const f = this.form;

    switch (key) {
      case 'jobSummary': {
        const calls: Observable<any>[] = [
          this.updateEmployee(this.employeeBody({
            dateHired: this.nul(f.dateHired),
            startDateAgencyEmployment: this.nul(f.startDateAgencyEmployment),
            startDateProbationaryEmployment: this.nul(f.startDateProbationaryEmployment),
            startDateRegularEmployment: this.nul(f.startDateRegularEmployment)
          }))
        ];
        const a = this.currentAssignment;
        if (a) {
          calls.push(this.assignmentsService.updateEmployeeAssignments({ ...a, employmentStatus: f.employmentStatus,     movementType: f.movementType || a.movementType || MOVEMENT_TYPES, } as any));
        }
        return forkJoin(calls);
      }

      case 'compensation': {
        const c = this.compensation;
        const values = {
          basicSalary: f.basicSalary,
          currentDailyRate: f.currentDailyRate,
          promotionalAllowance: f.promotionalAllowance,
          incentiveAllowance: f.incentiveAllowance,
          hazardPay: f.hazardPay,
          regionGoverningWageRate: this.nul(f.regionGoverningWageRate),
          incomeClassification: this.nul(f.incomeClassification),
        };
      
        if (c) {
          return this.compensationsService.updateEmployeeCompensation({ ...c, ...values } as any);
        }
      
        const assignment =
          this.employee.assignments?.find((a: any) => a.isCurrent) ??
          this.employee.assignments?.[0];
      
        if (!assignment) {
          throw new Error("This employee has no assignment yet. Add an assignment first.");
        }
      
        return this.compensationsService.createEmployeeCompensation({
          employeeId: this.employee.id,
          assignmentId: assignment.id,
          ...values,
        } as any);
      }

      case 'personal':
        return this.updateEmployee(this.employeeBody({
          gender: f.gender, civilStatus: f.civilStatus,
          dateOfBirth: this.nul(f.dateOfBirth),
          birthplace: this.nul(f.birthplace),
          mothersMaidenName: this.nul(f.mothersMaidenName),
          nationality: this.nul(f.nationality)
        }));

      case 'contact':
        return forkJoin([
          this.updateEmployee(this.employeeBody({
            contactNumberOne: this.nul(f.contactNumberOne),
            contactNumberTwo: this.nul(f.contactNumberTwo),
            email: this.nul(f.email)
          })),
          this.saveAddress(ADDRESS_PRESENT, 'present'),
          this.saveAddress(ADDRESS_PERMANENT, 'permanent')
        ]);

      case 'emergency': {
        const c = this.emergencyContact;
        const values = {
          name: this.nul(f.name), relationship: this.nul(f.relationship),
          contactNumber: this.nul(f.contactNumber), address: this.nul(f.address)
        };
        return c
          ? this.emergencyService.updateEmployeeEmergencyContacts({ ...c, ...values } as any)
          : this.emergencyService.createEmployeeEmergencyContacts({ employeeId: this.employee.id, isPrimary: true, ...values } as any);
      }

      case 'government': {
        const g = this.employee.governmentIds;
        const values = {
          sssNumber: this.nul(f.sssNumber), pagIbigNumber: this.nul(f.pagIbigNumber),
          philHealthNumber: this.nul(f.philHealthNumber), tinNumber: this.nul(f.tinNumber),
          healthCardNumber: this.nul(f.healthCardNumber)
        };
        return g
          ? this.governmentIdsService.updateEmployeeGovernmentIds({ id: g.id, employeeId: this.employee.id, ...values } as any)
          : this.governmentIdsService.createEmployeeGovernmentIds({ employeeId: this.employee.id, ...values } as any);
      }
    }
    return null;
  }

  // Update if the address already exists, create if not, skip if all empty
  private saveAddress(type: number, prefix: string): Observable<any> {
    const f = this.form;
    const values = {
      street: this.nul(f[prefix + 'Street']), barangay: this.nul(f[prefix + 'Barangay']),
      city: this.nul(f[prefix + 'City']), province: this.nul(f[prefix + 'Province']),
      zipCode: this.nul(f[prefix + 'ZipCode'])
    };
    const existing = this.addressOf(type);

    if (existing) {
      return this.addressesService.updateEmployeeAddresses({ ...existing, ...values } as any);
    }
    if (Object.values(values).every(v => v === null)) {
      return of(null);
    }
    return this.addressesService.createEmployeeAddresses({ employeeId: this.employee.id, addressType: type, ...values } as any);
  }

  /* =========================================================
     SMALL HELPERS
     ========================================================= */

  // The ONLY place that calls the employee update endpoint
  private updateEmployee(body: any): Observable<any> {
    return this.employeesService.updateEmployee(body);
  }

  // PUT /api/Employees takes only these fields, so we send only these
  private employeeBody(changes: any): any {
    const e = this.employee;
    return {
      id: e.id,
      employeeNumber: e.employeeNumber,
      firstName: e.firstName,
      middleName: e.middleName,
      lastName: e.lastName,
      suffix: e.suffix,
      dateOfBirth: this.nul(this.dateInput(e.dateOfBirth)),
      birthplace: e.birthplace,
      gender: e.gender,
      civilStatus: e.civilStatus,
      nationality: e.nationality,
      bloodType: e.bloodType,
      memberCode: e.memberCode,
      contactNumberOne: e.contactNumberOne,
      contactNumberTwo: e.contactNumberTwo,
      email: e.email,
      mothersMaidenName: e.mothersMaidenName,
      fathersName: e.fathersName,
      photoUrl: e.photoUrl,
      dateHired: this.nul(this.dateInput(e.dateHired)),
      startDateAgencyEmployment: this.nul(this.dateInput(e.startDateAgencyEmployment)),
      startDateProbationaryEmployment: this.nul(this.dateInput(e.startDateProbationaryEmployment)),
      startDateRegularEmployment: this.nul(this.dateInput(e.startDateRegularEmployment)),
      isActive: e.isActive,
      ...changes
    };
  }

  private addressOf(type: number): any {
    const list = (this.employee && this.employee.addresses) || [];
    return list.find((x: any) => x.addressType === type) || null;
  }

  // "2024-05-01T00:00:00" -> "2024-05-01" for <input type="date">
  private dateInput(value?: string | null): string {
    return value ? value.substring(0, 10) : '';
  }

  // '' -> null so the API does not get empty strings
  private nul(value: any): any {
    return value === '' || value === undefined ? null : value;
  }

  private findLabel(list: { value: number; label: string }[], value: number): string {
    const found = list.find(item => item.value === value);
    return found ? found.label : '';
  }

  // Date text -> number, so dates can be compared and sorted
  private time(date: string): number {
    return new Date(date).getTime();
  }

  private joinAddress(a: any, withZip = false): string {
    const parts = [a.street, a.barangay, a.city, a.province];
    if (withZip) { parts.push(a.zipCode); }
    return parts.filter(p => p).join(', ');
  }

  private addressText(type: number): string {
    const list = (this.employee && this.employee.addresses) || [];
    const a = list.find((x: any) => x.addressType === type);
    return a ? this.joinAddress(a) : '';
  }

  private formatDateText(iso: string, format: string): string {
    return iso ? formatDate(iso, format, 'en-US') : '';
  }

  // Years between two dates, like "3.25"
  private tenureYears(start?: string | null, end?: string | null): string {
    if (!start) { return '0.00'; }
    const from = new Date(start).getTime();
    const to = end ? new Date(end).getTime() : Date.now();
    const years = Math.max(0, (to - from) / (1000 * 60 * 60 * 24 * 365.25));
    return years.toFixed(2);
  }
}
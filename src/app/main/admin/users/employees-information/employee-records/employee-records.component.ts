import { formatDate } from '@angular/common';
import { Component, HostListener, OnDestroy, OnInit } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';
import { forkJoin, Observable, of, Subject, throwError } from 'rxjs';
import { catchError, map, switchMap, takeUntil, tap } from 'rxjs/operators';
import {
  EmployeeAddressesService,
  EmployeeAssignmentsService,
  EmployeeCompensationsService,
  EmployeeEmergencyContactsService,
  EmployeeEducationsService,
  EmployeeGovernmentIdsService,
  EmployeesService
} from 'app/api/sidc-hris-services/employees-information-api';
import {
  DisciplinaryActionsService,
  EmployeeDisciplinaryCasesService,
  EmployeePerformanceEvaluationsService,
  EmployeeTrainingParticipantsService
} from 'app/api/sidc-hris-services/employee-development-records-api';

import {
  PositionsService,
  DepartmentsService,
  BranchesService,
  RegionsService,
  DivisionsService,
  StrategicGroupsService
} from 'app/api/sidc-hris-services/structure-api';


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

// Used when an assignment has no valid movement type saved yet
const MOVEMENT_HIRE = 1;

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

// Job Summary fields where you can pick OR type a new value
const LOOKUP_FIELDS = [
  { key: 'positionId',       lookup: 'positions',       nameKey: 'positionName',       label: 'Job Title' },
  { key: 'branchId',         lookup: 'branches',        nameKey: 'branchName',         label: 'Branch' },
  { key: 'departmentId',     lookup: 'departments',     nameKey: 'departmentName',     label: 'Department' },
  { key: 'regionId',         lookup: 'regions',         nameKey: 'regionName',         label: 'Region' },
  { key: 'divisionId',       lookup: 'divisions',       nameKey: 'divisionName',       label: 'Division' },
  { key: 'strategicGroupId', lookup: 'strategicGroups', nameKey: 'strategicGroupName', label: 'Strategic Group' }
];

const PAGE_SIZE = 1000;

// Employee search bar
const SEARCH_PAGE_SIZE = 100;   // same page size as the employee list page
const SEARCH_MAX_RESULTS = 8;   // rows shown in the dropdown

interface Option {
  value: any;
  label: string;
}

interface SearchItem {
  employeeNumber: string;
  name: string;
  position: string;
  searchText: string;   // normalized name + employee number
}

interface EditField {
  key: string;
  label: string;
  type: 'text' | 'number' | 'date' | 'email' | 'select' | 'combo';
  options?: Option[];
  lookup?: string;
  full?: boolean;
  required?: boolean;
}

const toOptions = (list: { value: any; label: string }[]) => list;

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
export class EmployeeRecordsComponent implements OnInit, OnDestroy {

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

  // Dropdown lists for the Job Summary edit modal
  lookups: { [key: string]: Option[] } = {
    positions: [], departments: [], branches: [], regions: [], divisions: [], strategicGroups: []
  };

  // Employee search bar
  searchTerm = '';
  searchOpen = false;
  searchLoading = false;
  searchError = '';
  searchResults: SearchItem[] = [];
  searchTotal = 0;
  searchIndex = 0;                      // highlighted result
  private searchList: SearchItem[] | null = null;   // null = not loaded yet

  // Cancels requests of the previous employee, so their data never shows on the next one
  private cancelLoads$ = new Subject<void>();
  private destroy$ = new Subject<void>();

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
    private governmentIdsService: EmployeeGovernmentIdsService,
    private educationsService: EmployeeEducationsService,
    private positionsService: PositionsService,
    private departmentsService: DepartmentsService,
    private branchesService: BranchesService,
    private regionsService: RegionsService,
    private divisionsService: DivisionsService,
    private strategicGroupsService: StrategicGroupsService
  ) { }

  /* =========================================================
     START
     ========================================================= */
  ngOnInit(): void {
    const tab = this.route.snapshot.queryParamMap.get('tab');
    if (this.navItems.some(n => n.key === tab)) {
      this.activeTab = tab as string;
    }

    this.loadLookups();

    // Runs now, and again every time the search bar opens another employee
    this.route.paramMap.pipe(takeUntil(this.destroy$)).subscribe(params => {
      this.employeeNumber = params.get('employeeNumber') || '';
      this.resetRecord();
      this.loadEmployee();
    });
  }

  ngOnDestroy(): void {
    this.cancelLoads$.next();
    this.destroy$.next();
  }

  // Clears the previous employee from the page
  private resetRecord(): void {
    this.employee = null;
    this.movementRows = [];
    this.trainingRows = [];
    this.disciplinaryRows = [];
    this.evaluations = [];
    this.chart = this.makeChart([]);
    this.openMenu = null;
    this.expandedKey = null;
    this.editModal = null;
    this.saving = false;
  }

  /* =========================================================
     EMPLOYEE SEARCH BAR
     ========================================================= */
  get showSearchResults(): boolean {
    return this.searchOpen && !!this.normalize(this.searchTerm);
  }

  onSearchFocus(): void {
    this.searchOpen = true;
    this.loadSearchList();
  }

  onSearch(): void {
    this.searchOpen = true;
    this.loadSearchList();
    this.filterSearch();
  }

  clearSearch(): void {
    this.searchTerm = '';
    this.filterSearch();
  }

  // Up / Down moves the highlight, Enter opens it (Esc is handled in onEscape)
  onSearchKey(event: KeyboardEvent): void {
    const count = this.searchResults.length;
    if (!this.showSearchResults || !count) { return; }

    if (event.key === 'ArrowDown') {
      event.preventDefault();
      this.searchIndex = (this.searchIndex + 1) % count;
    } else if (event.key === 'ArrowUp') {
      event.preventDefault();
      this.searchIndex = (this.searchIndex - 1 + count) % count;
    } else if (event.key === 'Enter') {
      event.preventDefault();
      this.openRecord(this.searchResults[this.searchIndex]);
    }
  }

  // Closes the results when focus leaves the search bar (e.g. Tab)
  onSearchFocusOut(event: FocusEvent): void {
    const box = event.currentTarget as HTMLElement;
    if (!box.contains(event.relatedTarget as Node | null)) { this.searchOpen = false; }
  }

  // Opens the chosen employee and stays on the same tab
  openRecord(item: SearchItem): void {
    this.searchOpen = false;
    this.clearSearch();
    if (item.employeeNumber === this.employeeNumber) { return; }

    this.router.navigate(['/employees-information', item.employeeNumber, 'employee-records'], {
      queryParamsHandling: 'preserve'
    });
  }

  // Every typed word must match, in any order
  private filterSearch(): void {
    const words = this.normalize(this.searchTerm).split(' ').filter(w => w);
    const found = words.length
      ? (this.searchList || []).filter(e => words.every(w => e.searchText.includes(w)))
      : [];
    this.searchTotal = found.length;
    this.searchResults = found.slice(0, SEARCH_MAX_RESULTS);
    this.searchIndex = 0;
  }

  // Loads the employee list once, the first time the search bar is used
  private loadSearchList(): void {
    if (this.searchList || this.searchLoading) { return; }
    this.searchLoading = true;
    this.searchError = '';

    const getPage = (page: number): Observable<any> =>
      this.employeesService.getAllEmployees(page, SEARCH_PAGE_SIZE) as Observable<any>;

    getPage(1).pipe(
      switchMap((first: any) => {
        const rest: Observable<any>[] = [];
        for (let p = 2; p <= (first?.totalPages ?? 1); p++) { rest.push(getPage(p)); }
        return rest.length ? forkJoin(rest).pipe(map((pages: any[]) => [first, ...pages])) : of([first]);
      }),
      takeUntil(this.destroy$)
    ).subscribe({
      next: (pages: any[]) => {
        const all: any[] = pages.reduce((list, p) => list.concat(p?.items ?? []), []);
        this.searchList = all.map(e => this.toSearchItem(e));
        this.searchLoading = false;
        this.filterSearch();
      },
      error: err => {
        console.error('Failed to load employees for search', err);
        this.searchLoading = false;
        this.searchError = 'Unable to load employees. Type again to retry.';
      }
    });
  }

  private toSearchItem(e: any): SearchItem {
    const jobs: any[] = e.assignments || [];
    const job = jobs.find(a => a.isCurrent) || jobs[0];
    return {
      employeeNumber: e.employeeNumber,
      name: this.nameOf(e),
      position: job?.positionName || '',
      searchText: this.normalize(
        [e.firstName, e.middleName, e.lastName, e.suffix, e.employeeNumber].filter(p => p).join(' '))
    };
  }

  // Lowercase, ñ -> n, no punctuation, single spaces
  private normalize(value: string | null | undefined): string {
    return (value ?? '')
      .normalize('NFD')
      .toLowerCase()
      .replace(/,/g, ' ')
      .replace(/[^a-z0-9\s]/g, '')
      .replace(/\s+/g, ' ')
      .trim();
  }

  /* =========================================================
     LOOKUPS (position, branch, department...)
     ========================================================= */

  // TODO: check the method names against your generated services
  private lookupApi: { [key: string]: { list: () => Observable<any>; create: (body: any) => Observable<any> } } = {
    positions: {
      list: () => this.positionsService.getAllPositions(1, PAGE_SIZE),
      create: body => this.positionsService.createPositions(body)
    },
    departments: {
      list: () => this.departmentsService.getAllDepartments(1, PAGE_SIZE),
      create: body => this.departmentsService.createDepartments(body)
    },
    branches: {
      list: () => this.branchesService.getAllBranches(1, PAGE_SIZE),
      create: body => this.branchesService.createBranches(body)
    },
    regions: {
      list: () => this.regionsService.getAllRegions(1, PAGE_SIZE),
      create: body => this.regionsService.createRegions(body)
    },
    divisions: {
      list: () => this.divisionsService.getAllDivisions(1, PAGE_SIZE),
      create: body => this.divisionsService.createDivisions(body)
    },
    strategicGroups: {
      list: () => this.strategicGroupsService.getAllStrategicGroups(1, PAGE_SIZE),
      create: body => this.strategicGroupsService.createStrategicGroups(body)
    }
  };

  private loadLookups(): void {
    Object.keys(this.lookupApi).forEach(key =>
      this.fetchOptions(key).subscribe({
        error: err => console.error('Failed to load ' + key, err)
      }));
  }

  // Loads one list and stores it (also updates the modal if it is open)
  private fetchOptions(key: string): Observable<Option[]> {
    return this.lookupApi[key].list().pipe(
      map((res: any) => {
        const items = Array.isArray(res) ? res
          : res?.items ?? res?.data?.items ?? res?.data ?? [];
        return items.map((x: any) => ({
          value: x.id,
          label: x.name ?? x.title ?? x.positionName ?? x.departmentName ?? x.branchName
            ?? x.regionName ?? x.divisionName ?? x.strategicGroupName ?? x.description ?? ''
        }));
      }),
      tap((list: Option[]) => {
        this.lookups[key] = list;
        const field = this.editModal?.fields.find(f => f.lookup === key);
        if (field) { field.options = list; }
      })
    );
  }

  private findOption(lookup: string, text: string): Option | undefined {
    const wanted = text.trim().toLowerCase();
    return this.lookups[lookup].find(o => o.label.trim().toLowerCase() === wanted);
  }

  // The name currently saved on the assignment
  private savedName(item: typeof LOOKUP_FIELDS[number], a: any): string {
    const option = this.lookups[item.lookup].find(o => o.value === a[item.key]);
    return option?.label || a[item.nameKey] || '';
  }

  // Turns the typed text into an id. Creates the item first if it does not exist.
  private resolveId(item: typeof LOOKUP_FIELDS[number], a: any): Observable<any> {
    const text = String(this.form[item.key] || '').trim();

    if (text === this.savedName(item, a)) { return of(a[item.key] ?? null); }
    // blank box: keep what is saved instead of clearing it
    if (!text) { return of(a[item.key] ?? null); }

    const existing = this.findOption(item.lookup, text);
    if (existing) { return of(existing.value); }

    return this.lookupApi[item.lookup].create({ name: text }).pipe(
      switchMap(() => this.fetchOptions(item.lookup)),
      switchMap(() => {
        const created = this.findOption(item.lookup, text);
        return created
          ? of(created.value)
          : throwError(() => ({ error: { message: item.label + ' was created but could not be found.' } }));
      })
    );
  }

  loadEmployee(): void {
    this.cancelLoads$.next();
    this.loading = false;

    if (!this.employeeNumber) {
      this.errorMessage = 'No employee number provided.';
      return;
    }

    this.loading = true;
    this.errorMessage = '';

    this.employeesService.getEmployeesByEmployeeNumber(this.employeeNumber).pipe(takeUntil(this.cancelLoads$)).subscribe({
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
    return this.employee ? this.nameOf(this.employee) : '';
  }

  private nameOf(e: any): string {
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
        address: (ed && ed.address) || 'n/a',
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
        // description: this.findLabel(MOVEMENT_TYPES, now.movementType) || '-',
        // startDate: now.effectiveFrom,
        // positionFrom: (before && before.positionName) || '-',
        // positionTo: now.positionName || '-',
        // divisionFrom: (before && before.branchName) || '-',
        // divisionTo: now.branchName || '-',
        // departmentFrom: (before && before.departmentName) || '-',
        // departmentTo: now.departmentName || '-'
      };
    });
  }

  /* =========================================================
     TRAINING
     ========================================================= */
  private loadTrainings(): void {
    // TODO: ask the backend for an employeeId filter. For now we filter here.
    this.trainingService.getAllEmployeeTrainingParticipants(1, PAGE_SIZE).pipe(takeUntil(this.cancelLoads$)).subscribe({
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
      .pipe(takeUntil(this.cancelLoads$))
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
    }).pipe(takeUntil(this.cancelLoads$)).subscribe((res: any) => {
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

  // Click anywhere closes the menu and the search results
  @HostListener('document:click')
  closeMenu(): void {
    this.openMenu = null;
    this.searchOpen = false;
  }

  // Esc closes the menu, the search results, the expanded table and the edit modal
  @HostListener('document:keydown.escape')
  onEscape(): void {
    this.openMenu = null;
    this.searchOpen = false;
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

  // Movement Type is only editable in the Job Summary modal when the employment status changed
  isFieldDisabled(key: string): boolean {
    if (this.editModal?.key !== 'jobSummary' || key !== 'movementType') { return false; }
    return !this.jobSummaryChanged();
  }

  // True when the employment status was changed in the Job Summary form
  private jobSummaryChanged(): boolean {
    const a = this.currentAssignment;
    if (!a) { return false; }
    return this.form.employmentStatus !== a.employmentStatus;
  }

  // The saved movement type, or Hire when none is saved yet
  private savedMovementType(): number {
    const t = this.currentAssignment?.movementType;
    return MOVEMENT_TYPES.some(m => m.value === t) ? t : MOVEMENT_HIRE;
  }

  saveEdit(): void {
    if (!this.editModal || !this.employee || this.saving) { return; }

    // Generic check: every field marked required must have a value
    const missing = this.editModal.fields.find(f =>
      f.required && (this.form[f.key] === null || this.form[f.key] === undefined || String(this.form[f.key]).trim() === ''));
    if (missing) {
      this.saveError = missing.label + ' is required.';
      return;
    }

    if (this.editModal.key === 'jobSummary') {
      const a = this.currentAssignment;
      if (a) {
        const f = this.form;

        if (this.jobSummaryChanged() && !f.movementType) {
          this.saveError = 'Please select a Movement Type when changing the employment status.';
          return;
        }

        // Ask before creating, so a typo does not become a new record
        const newItems = LOOKUP_FIELDS
          .filter(item => {
            const text = String(f[item.key] || '').trim();
            return text && text !== this.savedName(item, a) && !this.findOption(item.lookup, text);
          })
          .map(item => item.label + ': ' + String(f[item.key]).trim());

        if (newItems.length && !window.confirm('These will be added as new items:\n\n' + newItems.join('\n'))) {
          return;
        }
      }
    }

    if (this.editModal.key === 'education') {
      if (!this.form.level) {
        this.saveError = 'Please select a Level.';
        return;
      }
      if (!this.form.schoolName || !this.form.yearStarted) {
        this.saveError = 'Name of Institution and Year Started are required.';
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
        this.searchList = null;         // names may have changed: reload the search list next time
        this.loadEmployee();            // reload so every card shows the new data
      },
      error: err => {
        this.saving = false;
        console.error('Save failed', err);
        this.saveError = (err && err.error && (err.error.message || err.error.title || err.error.detail)) || 'Unable to save. Please try again.';
      }
    });
  }

  // Runs when a dropdown in the modal changes
  onFieldChange(key: string): void {
    if (!this.editModal) { return; }

    // Job Summary: if the status went back to the saved one, restore the saved movement type
    if (this.editModal.key === 'jobSummary' && key === 'employmentStatus') {
      if (!this.jobSummaryChanged()) {
        this.form.movementType = this.savedMovementType();
      }
      return;
    }

    // Education: load that level's saved data and show/hide the Course field
    if (this.editModal.key !== 'education' || key !== 'level') { return; }

    const level = this.form.level;
    if (level === null || level === undefined) { return; }

    this.editModal.fields = this.educationFields(level);
    this.form = this.educationForm(level);
  }

  /* ---------- 0. PROFILE (name, employee number, active status) ---------- */
  openEditProfile(): void {
    const e = this.employee;
    this.openEdit('profile', 'Edit Employee Profile', [
      { key: 'employeeNumber', label: 'Employee Number', type: 'text', full: true, required: true },
      { key: 'firstName',  label: 'First Name',  type: 'text', required: true },
      { key: 'middleName', label: 'Middle Name', type: 'text' },
      { key: 'lastName',   label: 'Last Name',   type: 'text', required: true },
      { key: 'suffix',     label: 'Suffix',      type: 'text' },
      { key: 'isActive',   label: 'Status',      type: 'select', full: true,
        options: [{ value: true, label: 'Active' }, { value: false, label: 'Separated' }] }
    ], {
      employeeNumber: e.employeeNumber ?? '',
      firstName: e.firstName ?? '',
      middleName: e.middleName ?? '',
      lastName: e.lastName ?? '',
      suffix: e.suffix ?? '',
      isActive: e.isActive ?? true
    });
  }

  /* ---------- 1. JOB SUMMARY ---------- */
  openEditJobSummary(): void {
    const e = this.employee, a = this.currentAssignment || {};

    // These boxes hold the NAME (text). It is turned into an id when saving.
    const names: any = {};
    LOOKUP_FIELDS.forEach(item => names[item.key] = this.savedName(item, a));

    const combo = (key: string, extra: Partial<EditField> = {}): EditField => {
      const item = LOOKUP_FIELDS.find(x => x.key === key)!;
      return {
        key, label: item.label, type: 'combo', lookup: item.lookup,
        options: this.lookups[item.lookup], ...extra
      };
    };

    this.openEdit('jobSummary', 'Edit Job Summary', [
      { key: 'employmentStatus', label: 'Employment Status', type: 'select', options: toOptions(EMPLOYMENT_STATUSES) },
      { key: 'movementType', label: 'Movement Type (editable only when changing the status)', type: 'select', options: toOptions(MOVEMENT_TYPES) },
      combo('positionId', { full: true }),
      combo('branchId'),
      combo('departmentId'),
      combo('regionId'),
      combo('divisionId'),
      combo('strategicGroupId', { full: true }),
      { key: 'dateHired', label: 'Date Hired', type: 'date' },
      { key: 'startDateAgencyEmployment', label: 'Start Date of Agency Employment', type: 'date' },
      { key: 'startDateProbationaryEmployment', label: 'Start Date of Probationary Employment', type: 'date' },
      { key: 'startDateRegularEmployment', label: 'Start Date of Regular Employment', type: 'date' }
    ], {
      ...names,
      employmentStatus: a.employmentStatus ?? null,
      // no saved movement type (null or 0) -> default to Hire
      movementType: this.savedMovementType(),
      dateHired: this.dateInput(e.dateHired),
      startDateAgencyEmployment: this.dateInput(e.startDateAgencyEmployment),
      startDateProbationaryEmployment: this.dateInput(e.startDateProbationaryEmployment),
      startDateRegularEmployment: this.dateInput(e.startDateRegularEmployment)
    });

    // Refresh the lists every time the modal opens
    this.loadLookups();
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

  /* ---------- 7. EDUCATION (pick a level inside the modal) ---------- */
  openEditEducation(level: number = 1): void {
    this.openEdit('education', 'Edit Educational Background',
      this.educationFields(level), this.educationForm(level));
  }

  private educationFields(level: number): EditField[] {
    const row = EDUCATION_ROWS.find(r => r.level === level);

    return [
      { key: 'level', label: 'Level', type: 'select', full: true,
        options: EDUCATION_ROWS.map(r => ({ value: r.level, label: r.label })) },
      { key: 'schoolName', label: 'Name of Institution', type: 'text', full: true },
      ...(row && row.hasCourse
        ? [{ key: 'courseProgram', label: 'Course / Program', type: 'text', full: true } as EditField]
        : []),
      { key: 'address', label: 'Address', type: 'text', full: true },
      { key: 'yearStarted', label: 'Year Started', type: 'number' },
      { key: 'yearGraduated', label: 'Year Graduated', type: 'number' },
      { key: 'isGraduate', label: 'Graduate?', type: 'select',
        options: [{ value: true, label: 'Yes' }, { value: false, label: 'No' }] },
      { key: 'honors', label: 'Honors', type: 'text' }
    ];
  }

  private educationForm(level: number): any {
    const ed = this.educationOf(level) || {};
    return {
      level,
      schoolName: ed.schoolName ?? '',
      address: ed.address ?? '',
      courseProgram: ed.courseProgram ?? '',
      yearStarted: ed.yearStarted || null,
      yearGraduated: ed.yearGraduated || null,
      isGraduate: ed.isGraduate ?? false,
      honors: ed.honors ?? ''
    };
  }

  // Not built yet
  openEditMovement(): void { }
  openEditTraining(): void { }
  openEditDisciplinary(): void { }

  /* =========================================================
     SAVE: decides which update endpoint(s) to call
     ========================================================= */
  private buildRequest(key: string): Observable<any> | null {
    const f = this.form;

    switch (key) {
      case 'profile': {
        const e = this.employee;
        const newNumber = String(f.employeeNumber).trim();

        // One call: name, employee number and active status all go through the employee update
        return this.updateEmployee(this.employeeBody({
          employeeNumber: newNumber,
          firstName: String(f.firstName).trim(),
          middleName: this.nul(String(f.middleName || '').trim()),
          lastName: String(f.lastName).trim(),
          suffix: this.nul(String(f.suffix || '').trim()),
          isActive: f.isActive ?? e.isActive
        })).pipe(
          // loadEmployee() reads this.employeeNumber, so point it at the new number
          tap(() => { this.employeeNumber = newNumber; })
        );
      }

      case 'jobSummary': {
        const employeeCall = this.updateEmployee(this.employeeBody({
          dateHired: this.nul(f.dateHired),
          startDateAgencyEmployment: this.nul(f.startDateAgencyEmployment),
          startDateProbationaryEmployment: this.nul(f.startDateProbationaryEmployment),
          startDateRegularEmployment: this.nul(f.startDateRegularEmployment)
        }));

        const a = this.currentAssignment;
        if (!a) { return employeeCall; }

        // Step 1: get every id (creating new items). Step 2: save.
        const ids: { [key: string]: Observable<any> } = {};
        LOOKUP_FIELDS.forEach(item => ids[item.key] = this.resolveId(item, a));

        return forkJoin(ids).pipe(
          switchMap((resolved: any) => {
            const body: any = {
              ...a,
              ...resolved,
              employmentStatus: f.employmentStatus ?? a.employmentStatus,
              // form value, else the saved one, else Hire
              movementType: f.movementType ?? this.savedMovementType()
            };

            // read-only display fields the command does not take
            ['employeeName', 'positionName', 'departmentName', 'branchName',
             'regionName', 'divisionName', 'strategicGroupName'].forEach(k => delete body[k]);

            // a missing property is safer than an explicit null for the server's JSON binder
            Object.keys(body).forEach(k => {
              if (body[k] === null || body[k] === undefined) { delete body[k]; }
            });

            return forkJoin([
              employeeCall,
              this.assignmentsService.updateEmployeeAssignments(body as any)
            ]);
          })
        );
      }

      case 'compensation': {
        const c = this.compensation;

        // numbers: '' -> 0, strings -> real numbers (the modal returns strings)
        const money = (v: any) => this.num(v) ?? 0;

        const values = {
          basicSalary: money(f.basicSalary),
          promotionalAllowance: money(f.promotionalAllowance),
          incentiveAllowance: money(f.incentiveAllowance),
          hazardPay: money(f.hazardPay),
          regionGoverningWageRate: this.nul(f.regionGoverningWageRate)
          // currentDailyRate and incomeClassification are not in the form,
          // so they are left out. On update, ...c keeps their saved values.
        };

        // Has a record -> PUT (update)
        if (c) {
          return this.compensationsService.updateEmployeeCompensation({ ...c, ...values } as any);
        }

        // No record yet -> POST (create), needs the current assignment
        const assignment =
          this.employee.assignments?.find((a: any) => a.isCurrent) ??
          this.employee.assignments?.[0];

        if (!assignment) {
          return throwError(() => ({
            error: { message: 'This employee has no assignment yet. Add an assignment first.' }
          }));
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

      case 'education': {
        const level = Number(f.level);
        const existing = this.educationOf(level);

        const values = {
          level,
          schoolName: this.nul(f.schoolName),
          address: this.nul(f.address),
          courseProgram: this.nul(f.courseProgram),
          yearStarted: this.num(f.yearStarted),
          yearGraduated: this.num(f.yearGraduated),
          isGraduate: f.isGraduate === true,
          honors: this.nul(f.honors)
        };

        // Has a record -> PUT (update, needs id). No record yet -> POST (create, needs employeeId).
        return existing
          ? this.educationsService.updateEmployeeEducations({ id: existing.id, ...values } as any)
          : this.educationsService.createEmployeeEducations({ employeeId: this.employee.id, ...values } as any);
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

  private educationOf(level: number): any {
    const list = (this.employee && this.employee.educations) || [];
    return list.find((x: any) => x.level === level) || null;
  }

  // "2024-05-01T00:00:00" -> "2024-05-01" for <input type="date">
  private dateInput(value?: string | null): string {
    return value ? value.substring(0, 10) : '';
  }

  // '' -> null so the API does not get empty strings
  private nul(value: any): any {
    return value === '' || value === undefined ? null : value;
  }

  // '' -> null, otherwise a real number (inputs give back strings)
  private num(value: any): number | null {
    return value === '' || value === null || value === undefined ? null : Number(value);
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

  private tenureYears(start?: string | null, end?: string | null): string {
    if (!start) { return '0.00'; }
    const from = new Date(start).getTime();
    const to = end ? new Date(end).getTime() : Date.now();
    const years = Math.max(0, (to - from) / (1000 * 60 * 60 * 24 * 365.25));
    return years.toFixed(2);
  }
}
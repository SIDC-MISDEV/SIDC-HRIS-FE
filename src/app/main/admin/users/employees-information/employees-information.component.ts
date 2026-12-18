import { Component, OnInit } from '@angular/core';
import { Router } from '@angular/router';
import { forkJoin, Observable, of } from 'rxjs';
import { finalize, map, switchMap } from 'rxjs/operators';
import { EmployeesService } from 'app/api/sidc-hris-services/employees-information-api';

// ---- API response shapes (from your sample response) ----
interface AssignmentDto {
  positionName: string | null;
  departmentName: string | null;
  branchName: string | null;
  regionName: string | null;
  divisionName: string | null;
  strategicGroupName: string | null;
  employmentStatus: number;
  isCurrent: boolean;
}

interface AddressDto {
  addressType: number;
  street: string;
  barangay: string;
  city: string;
  province: string;
  zipCode: string;
}

interface EmployeeDto {
  id: string;
  employeeNumber: string;
  firstName: string;
  middleName: string | null;
  lastName: string;
  suffix: string | null;
  isActive: boolean;
  startDateRegularEmployment: string | null;
  addresses: AddressDto[];
  assignments: AssignmentDto[];
}

interface PagedResponse<T> {
  items: T[];
  totalCount: number;
  page: number;
  pageSize: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

// ---- View model used by the table ----
interface Employee {
  id: string;
  serviceStatus: 'Active' | 'Separated';
  employeeNumber: string;
  name: string;
  status: string;
  position: string;
  department: string;
  region: string;
  address: string;
  link?: boolean;
  searchText: string;   // normalized name + employee number
}

// TODO: confirm these values against your backend enum
const EMPLOYMENT_STATUS: Record<number, string> = {
  1: 'Agency',
  2: 'Probationary',
  3: 'Contractual',
  4: 'Regular1',
  5: 'Regular2',
  6: 'Regular3',
};

// Largest page the API will give us. Keep this at or below the server's limit.
const API_PAGE_SIZE = 100;

@Component({
  selector: 'app-employees-information',
  templateUrl: './employees-information.component.html',
  styleUrls: ['./employees-information.component.scss']
})
export class EmployeesInformationComponent implements OnInit {
  searchTerm = '';
  loading = false;
  errorMessage = '';
  spinnerBars = Array.from({ length: 12 }, (_, i) => i);

  employees: Employee[] = [];
  filteredEmployees: Employee[] = [];

  // ---- pagination ----
  currentPage = 1;
  readonly pageSize = 10;          // rows shown per page in the table
  pagedEmployees: Employee[] = [];

  constructor(
    private employeesService: EmployeesService,
    private router: Router
  ) {}

  ngOnInit(): void {
    this.loadEmployees();
  }

  trackById(_: number, e: Employee): string { return e.id; }

  /* =========================================================
     LOAD (every page from the database)
     ========================================================= */
  loadEmployees(): void {
    this.loading = true;
    this.errorMessage = '';

    this.fetchAllEmployees()
      .pipe(finalize(() => (this.loading = false)))
      .subscribe({
        next: (items: EmployeeDto[]) => {
          this.employees = items.map(dto => this.toViewModel(dto));
          this.onSearch();
        },
        error: err => {
          console.error('Failed to load employees', err);
          this.errorMessage = 'Unable to load employees. Please try again.';
          this.employees = [];
          this.filteredEmployees = [];
          this.updatePagedEmployees();
        }
      });
  }

  // Gets page 1, reads totalPages, then gets the remaining pages in parallel
  private fetchAllEmployees(): Observable<EmployeeDto[]> {
    return this.employeesService.getAllEmployees(1, API_PAGE_SIZE).pipe(
      switchMap((first: PagedResponse<EmployeeDto>) => {
        const remaining = Array.from(
          { length: Math.max(0, (first?.totalPages ?? 1) - 1) },
          (_, i) => this.employeesService.getAllEmployees(i + 2, API_PAGE_SIZE) as Observable<any>
        );
        return remaining.length
          ? forkJoin(remaining).pipe(map((rest: any[]) => [first, ...rest]))
          : of([first]);
      }),
      map((pages: PagedResponse<EmployeeDto>[]) =>
        pages.reduce((all, p) => all.concat(p?.items ?? []), [] as EmployeeDto[]))
    );
  }

  /* =========================================================
     SEARCH
     ========================================================= */
  onSearch(): void {
    const words = this.normalize(this.searchTerm).split(' ').filter(Boolean);
    // Every typed word must match, in any order
    this.filteredEmployees = this.employees.filter(e =>
      words.every(word => e.searchText.includes(word))
    );
    this.currentPage = 1;
    this.updatePagedEmployees();
  }

  clearSearch(): void {
    this.searchTerm = '';
    this.onSearch();
  }

  /** Lowercase, ñ -> n, drop punctuation, collapse spaces */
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
     PAGINATION
     ========================================================= */
  get pageWindow(): number[] {
    const size = Math.min(5, this.totalPages);
    const start = Math.max(1, Math.min(this.currentPage - 2, this.totalPages - size + 1));
    return Array.from({ length: size }, (_, i) => start + i);
  }

  get totalItems(): number {
    return this.filteredEmployees.length;
  }

  get totalPages(): number {
    return Math.max(1, Math.ceil(this.totalItems / this.pageSize));
  }

  get startIndex(): number {
    return this.totalItems === 0 ? 0 : (this.currentPage - 1) * this.pageSize + 1;
  }

  get endIndex(): number {
    return Math.min(this.currentPage * this.pageSize, this.totalItems);
  }

  /** Page numbers to show; null = ellipsis */
  get visiblePages(): (number | null)[] {
    const total = this.totalPages;
    const current = this.currentPage;
    if (total <= 7) {
      return Array.from({ length: total }, (_, i) => i + 1);
    }
    const pages: (number | null)[] = [1];
    const start = Math.max(2, current - 1);
    const end = Math.min(total - 1, current + 1);
    if (start > 2) { pages.push(null); }
    for (let i = start; i <= end; i++) { pages.push(i); }
    if (end < total - 1) { pages.push(null); }
    pages.push(total);
    return pages;
  }

  private updatePagedEmployees(): void {
    const start = (this.currentPage - 1) * this.pageSize;
    this.pagedEmployees = this.filteredEmployees.slice(start, start + this.pageSize);
  }

  goToPage(page: number): void {
    if (page < 1 || page > this.totalPages || page === this.currentPage) { return; }
    this.currentPage = page;
    this.updatePagedEmployees();
  }

  /* =========================================================
     MAPPING HELPERS
     ========================================================= */
  private toViewModel(dto: EmployeeDto): Employee {
    const assignment =
      dto.assignments?.find(a => a.isCurrent) ?? dto.assignments?.[0];

    return {
      id: dto.id,
      serviceStatus: dto.isActive ? 'Active' : 'Separated',
      employeeNumber: dto.employeeNumber,
      name: this.buildName(dto),
      status: assignment ? EMPLOYMENT_STATUS[assignment.employmentStatus] ?? '' : '',
      position: assignment?.positionName ?? '',
      department: assignment?.departmentName ?? assignment?.branchName ?? '',
      region: assignment?.regionName || assignment?.divisionName || '',
      address: this.buildAddress(dto.addresses),
      link: dto.isActive,
      searchText: this.normalize(
        [dto.firstName, dto.middleName, dto.lastName, dto.suffix, dto.employeeNumber]
          .filter(Boolean)
          .join(' ')
      )
    };
  }

  private buildName(dto: EmployeeDto): string {
    const middleInitial = dto.middleName ? `${dto.middleName.charAt(0)}.` : '';
    return [dto.firstName, middleInitial, dto.lastName, dto.suffix]
      .filter(Boolean)
      .join(' ');
  }

  private buildAddress(addresses: AddressDto[]): string {
    // addressType meaning isn't in the sample; using the first address.
    // Change to addresses.find(a => a.addressType === X) once you know which is "work".
    const a = addresses?.[0];
    return a ? [a.barangay, a.city, a.province].filter(Boolean).join(', ') : '';
  }

  openEmployee(e: Employee): void {
    this.router.navigate(['/employees-information', e.employeeNumber, 'employee-records']);
  }
}
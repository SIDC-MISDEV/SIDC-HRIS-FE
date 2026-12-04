import { NgModule, ModuleWithProviders, SkipSelf, Optional } from '@angular/core';
import { Configuration } from './configuration';
import { HttpClient } from '@angular/common/http';


import { EmployeeAddressesService } from './api/employeeAddresses.service';
import { EmployeeAssignmentsService } from './api/employeeAssignments.service';
import { EmployeeCompensationsService } from './api/employeeCompensations.service';
import { EmployeeDependentsService } from './api/employeeDependents.service';
import { EmployeeEducationsService } from './api/employeeEducations.service';
import { EmployeeEmergencyContactsService } from './api/employeeEmergencyContacts.service';
import { EmployeeGovernmentIdsService } from './api/employeeGovernmentIds.service';
import { EmployeesService } from './api/employees.service';

@NgModule({
  imports:      [],
  declarations: [],
  exports:      [],
  providers: [
    EmployeeAddressesService,
    EmployeeAssignmentsService,
    EmployeeCompensationsService,
    EmployeeDependentsService,
    EmployeeEducationsService,
    EmployeeEmergencyContactsService,
    EmployeeGovernmentIdsService,
    EmployeesService ]
})
export class ApiModule {
    public static forRoot(configurationFactory: () => Configuration): ModuleWithProviders<ApiModule> {
        return {
            ngModule: ApiModule,
            providers: [ { provide: Configuration, useFactory: configurationFactory } ]
        };
    }

    constructor( @Optional() @SkipSelf() parentModule: ApiModule,
                 @Optional() http: HttpClient) {
        if (parentModule) {
            throw new Error('ApiModule is already loaded. Import in your base AppModule only.');
        }
        if (!http) {
            throw new Error('You need to import the HttpClientModule in your AppModule! \n' +
            'See also https://github.com/angular/angular/issues/20575');
        }
    }
}

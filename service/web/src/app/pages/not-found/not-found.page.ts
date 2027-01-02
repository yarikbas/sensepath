import { Component } from '@angular/core';
import { MatButtonModule } from '@angular/material/button';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  selector: 'app-not-found-page',
  imports: [MatButtonModule, RouterLink, TranslocoPipe],
  template: `
    <h1>{{ 'pages.notFound' | transloco }}</h1>
    <p>{{ 'notFound.text' | transloco }}</p>
    <a mat-flat-button routerLink="/">{{ 'notFound.back' | transloco }}</a>
  `,
})
export class NotFoundPage {}

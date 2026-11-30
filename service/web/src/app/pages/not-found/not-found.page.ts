import { Component } from '@angular/core';
import { RouterLink } from '@angular/router';
import { TranslocoPipe } from '@jsverse/transloco';

@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink, TranslocoPipe],
  template: `
    <h1>{{ 'pages.notFound' | transloco }}</h1>
    <p>{{ 'notFound.text' | transloco }}</p>
    <a routerLink="/">{{ 'notFound.back' | transloco }}</a>
  `,
})
export class NotFoundPage {}

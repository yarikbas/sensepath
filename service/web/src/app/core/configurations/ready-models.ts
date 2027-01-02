import { Injectable, inject } from '@angular/core';
import { TranslocoService } from '@jsverse/transloco';
import { DevicesApi } from '../devices/devices-api';
import { PublishedModel } from '../devices/devices.models';
import { ThingList } from '../things/things';

/** Longer lists are not remembered by ear. */
const EXAMPLES = 3;

/** The models a configuration can be made of, with words for the person. */
export class ReadyModelList {
  constructor(
    private readonly all: readonly PublishedModel[],
    private readonly i18n: TranslocoService,
  ) {}

  /** The one of the site first. Its earlier versions stay only for those who have them. */
  get offered(): PublishedModel[] {
    const [starter] = this.all.filter((m) => m.starter).sort(newestFirst);
    const others = this.all.filter((m) => !m.starter).sort(newestFirst);
    return starter ? [starter, ...others] : others;
  }

  find(id: string): PublishedModel | null {
    return this.all.find((m) => m.id === id) ?? null;
  }

  title(model: PublishedModel, things: ThingList): string {
    if (model.starter) {
      return this.i18n.translate('readyModels.starter');
    }
    // Models published before they had titles are called by their classes: "keys, my-mug (v1)".
    const keys = model.name.replace(/ \(v\d+\)$/, '').split(', ');
    const list = things.with(model);
    return model.title || keys.map((key) => list.nameOf(key)).join(', ');
  }

  /** What it is for and a few examples: "Для дому. Знаходить: ключі, чашка, телефон і ще 10." */
  about(model: PublishedModel, things: ThingList): string {
    const list = things.with(model);
    const names = model.labels.map((key) => list.nameOf(key).toLocaleLowerCase());
    const left = names.length - EXAMPLES;
    return [
      model.purpose === 'General'
        ? ''
        : this.i18n.translate(`readyModels.purpose.${model.purpose}`),
      this.i18n.translate(left > 0 ? 'readyModels.findsMore' : 'readyModels.finds', {
        names: names.slice(0, EXAMPLES).join(', '),
        count: left,
      }),
      model.author ? this.i18n.translate('model.author', { author: model.author }) : '',
    ]
      .filter(Boolean)
      .join(' ');
  }
}

@Injectable({ providedIn: 'root' })
export class ReadyModels {
  private readonly api = inject(DevicesApi);
  private readonly i18n = inject(TranslocoService);

  async load(): Promise<ReadyModelList> {
    return new ReadyModelList(await this.api.models(), this.i18n);
  }
}

const newestFirst = (a: PublishedModel, b: PublishedModel) =>
  Date.parse(b.publishedAt) - Date.parse(a.publishedAt);

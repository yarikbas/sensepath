import { Injectable, inject } from '@angular/core';
import { CatalogApi } from './catalog-api';

/** Names of object classes by key. An unknown key (another person's own class) stays as it is. */
export class ClassNameList {
  constructor(private readonly names: ReadonlyMap<string, string> = new Map()) {}

  of(key: string): string {
    return this.names.get(key) ?? key;
  }

  /** The same list for a model of another person: their names of its classes come first. */
  with(theirs: Record<string, string> | undefined): ClassNameList {
    return new ClassNameList(new Map([...this.names, ...Object.entries(theirs ?? {})]));
  }

  /** The same list with these names for the keys it does not know. */
  or(others: Record<string, string> | undefined): ClassNameList {
    return new ClassNameList(new Map([...Object.entries(others ?? {}), ...this.names]));
  }

  /**
   * The devices service names a model after its first class keys and version: "keys, my-mug (v1)".
   * Pages show the version on their own, so only the classes are left here.
   */
  ofModel(modelName: string): string {
    return modelName
      .replace(/ \(v\d+\)$/, '')
      .split(', ')
      .map((key) => this.of(key))
      .join(', ');
  }
}

/** Devices and training know classes only by key; people should see names. */
@Injectable({ providedIn: 'root' })
export class ClassNames {
  private readonly api = inject(CatalogApi);

  /** Never fails: without catalog the keys are still better than no page. */
  async load(): Promise<ClassNameList> {
    try {
      const classes = await this.api.listClasses();
      return new ClassNameList(new Map(classes.map((c) => [c.key, c.name])));
    } catch {
      return new ClassNameList();
    }
  }
}

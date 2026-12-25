import { Injectable, inject } from '@angular/core';
import { CatalogApi } from './catalog-api';

/** Names of object classes by key. An unknown key (another person's own class) stays as it is. */
export class ClassNameList {
  constructor(private readonly names: ReadonlyMap<string, string> = new Map()) {}

  of(key: string): string {
    return this.names.get(key) ?? key;
  }

  /** The same list for one model: the names its owner gave to its classes come first. */
  with(theirs: Record<string, string> | undefined): ClassNameList {
    return new ClassNameList(new Map([...this.names, ...Object.entries(theirs ?? {})]));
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

/**
 * Devices know classes only by key; people should see names. Only the names of the shared library are
 * here: a key of a personal class may be another thing for another person, so those names come with
 * the model.
 */
@Injectable({ providedIn: 'root' })
export class ClassNames {
  private readonly api = inject(CatalogApi);

  /**
   * Never fails: without catalog the keys are still better than no page.
   * @param own also the person's own classes: only for what they made themselves.
   */
  async load({ own = false } = {}): Promise<ClassNameList> {
    try {
      const classes = await this.api.listClasses();
      return new ClassNameList(
        new Map(classes.filter((c) => own || c.library).map((c) => [c.key, c.name])),
      );
    } catch {
      return new ClassNameList();
    }
  }
}

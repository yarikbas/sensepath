import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { ModelsPage } from './models.page';
import { TrainingApi } from '../../core/training/training-api';
import { AuthService } from '../../core/auth/auth.service';
import { TrainedModel } from '../../core/training/training.models';
import { MODEL } from '../../../testing/training';
import { translocoTesting } from '../../../testing/i18n';

describe('ModelsPage', () => {
  const api = { models: vi.fn(), publish: vi.fn(), unpublish: vi.fn(), share: vi.fn() };

  async function setup(models: TrainedModel[], admin: boolean) {
    api.models.mockReset().mockResolvedValue(models);
    api.publish.mockReset();
    api.unpublish.mockReset();
    api.share.mockReset();
    await TestBed.configureTestingModule({
      imports: [ModelsPage, translocoTesting()],
      providers: [
        provideRouter([]),
        { provide: TrainingApi, useValue: api },
        { provide: AuthService, useValue: { hasAnyRole: () => admin } },
      ],
    }).compileComponents();
    const fixture = TestBed.createComponent(ModelsPage);
    await fixture.whenStable();
    fixture.detectChanges();
    return { fixture, el: fixture.nativeElement as HTMLElement };
  }

  it('lists models with their quality in plain numbers', async () => {
    const { el } = await setup([MODEL], false);

    const row = el.querySelector('tbody tr')!;
    expect(row.textContent).toContain('Гроші');
    expect(row.textContent).toContain('v3');
    expect(row.textContent).toContain('82%');
    expect(row.textContent).toContain('Не опубліковано');
    expect(el.querySelector('button.publish')).toBeNull();
  });

  it('lets an admin publish and unpublish', async () => {
    const { fixture, el } = await setup([MODEL], true);
    api.publish.mockResolvedValue({
      ...MODEL,
      published: true,
      publishedAt: '2026-12-10T12:00:00Z',
    });

    el.querySelector<HTMLButtonElement>('button.publish')!.click();
    await fixture.whenStable();
    fixture.detectChanges();

    expect(api.publish).toHaveBeenCalledWith('m1');
    expect(el.querySelector('tbody tr')!.textContent).toContain('Опубліковано');
    expect(el.querySelector('button.unpublish')).not.toBeNull();
  });

  it('lets the owner allow everyone to use the model and take it back', async () => {
    const { fixture, el } = await setup([MODEL], false);
    const access = () => el.querySelector('td.access')!.textContent!;
    const press = async () => {
      el.querySelector<HTMLButtonElement>('button.share')!.click();
      await fixture.whenStable();
      fixture.detectChanges();
    };
    expect(access()).toContain('Лише ви');

    api.share.mockResolvedValue({ ...MODEL, sharedAt: '2026-12-22T12:00:00Z' });
    await press();
    expect(api.share).toHaveBeenLastCalledWith('m1', true);
    expect(access()).toContain('Усі, з 22 груд. 2026');

    api.share.mockResolvedValue(MODEL);
    await press();
    expect(api.share).toHaveBeenLastCalledWith('m1', false);
    expect(access()).toContain('Лише ви');
  });

  it('leaves that choice to the owner, even for an admin', async () => {
    const { el } = await setup([{ ...MODEL, mine: false }], true);

    expect(el.querySelector('td.access')!.textContent).toContain('Лише власник');
    expect(el.querySelector('button.share')).toBeNull();
    expect(el.querySelector('button.publish')).not.toBeNull();
  });

  it('warns before publishing a model without an OAK blob', async () => {
    const { el } = await setup([{ ...MODEL, hasBlob: false }], true);

    expect(el.querySelector('tbody tr')!.textContent).toContain('лише для вебкамери');
  });

  it('says when there are no models yet', async () => {
    const { el } = await setup([], false);

    expect(el.textContent).toContain('Моделей ще немає');
  });
});

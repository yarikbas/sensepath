import { HttpErrorResponse } from '@angular/common/http';
import { trainingErrorKey } from './training-errors';

describe('trainingErrorKey', () => {
  const problem = (status: number, code?: string) =>
    new HttpErrorResponse({ status, error: code ? { code } : null });

  it('maps known codes to their own text', () => {
    expect(trainingErrorKey(problem(409, 'AlreadyTraining'))).toBe(
      'trainingErrors.AlreadyTraining',
    );
    expect(trainingErrorKey(problem(400, 'InvalidEpochs'))).toBe('trainingErrors.InvalidEpochs');
    expect(trainingErrorKey(problem(409, 'WrongStatus'))).toBe('trainingErrors.WrongStatus');
    expect(trainingErrorKey(problem(402, 'SubscriptionRequired'))).toBe(
      'trainingErrors.SubscriptionRequired',
    );
    expect(trainingErrorKey(problem(409, 'NoComputer'))).toBe('trainingErrors.NoComputer');
    expect(trainingErrorKey(problem(409, 'TooManyComputers'))).toBe(
      'trainingErrors.TooManyComputers',
    );
    expect(trainingErrorKey(problem(400, 'InvalidComputerName'))).toBe(
      'trainingErrors.InvalidComputerName',
    );
  });

  it('treats missing and forbidden alike, and network errors separately', () => {
    expect(trainingErrorKey(problem(404, 'NotFound'))).toBe('common.notFound');
    expect(trainingErrorKey(problem(403, 'Forbidden'))).toBe('common.notFound');
    expect(trainingErrorKey(problem(0))).toBe('common.networkError');
  });

  it('falls back to a general message', () => {
    expect(trainingErrorKey(problem(422))).toBe('trainingErrors.Unknown');
    expect(trainingErrorKey(new Error('boom'))).toBe('trainingErrors.Unknown');
  });
});

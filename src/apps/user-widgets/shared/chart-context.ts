import type {TargetUser} from '../../../types';

/** Context needed by chart widgets that access user data. */
export interface ChartContext {
  targetUser: TargetUser;
}

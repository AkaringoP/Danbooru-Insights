/**
 * The user dashboard's widgets, in their default order (the order the
 * dashboard has always had). Stage 3 lets the viewer reorder and hide them.
 */
import {createdTagsWidget} from './created-tags';
import {glanceWidget} from './glance';
import {historyWidget} from './history';
import {milestonesWidget} from './milestones';
import {monthlyWidget} from './monthly';
import {pieWidget} from './pie';
import {popularWidget} from './popular';
import {scatterWidget} from './scatter';
import type {UserWidgetDef} from './shared/context';
import {signatureWidget} from './signature';
import {tagCloudWidget} from './tag-cloud';
import {tasteTimelineWidget} from './taste-timeline';
import {uploaderTypeWidget} from './uploader-type';
import {uploadsWidget} from './uploads';

export const USER_WIDGETS: readonly UserWidgetDef[] = [
  glanceWidget,
  uploadsWidget,
  historyWidget,
  pieWidget,
  popularWidget,
  milestonesWidget,
  monthlyWidget,
  tasteTimelineWidget,
  signatureWidget,
  uploaderTypeWidget,
  createdTagsWidget,
  tagCloudWidget,
  scatterWidget,
];

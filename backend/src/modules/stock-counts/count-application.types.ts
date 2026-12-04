import type {CountStock} from '../inventory/inventory-count-snapshot.service';
import type {CountLineDto} from './stock-counts.dto';
export interface SurplusEvidence {proofId:string;snapshotId:string;productId:string;surplusQty:number;origin:string;quality:string;costSource:string;sourceId:string|null;unitCost:string|null;proofUrl:string;reason:string;checkerId:string;checkedAt:string}
export interface ConfirmedCountCost {proofId:string;countId:string;snapshotId:string;productId:string;surplusQty:number;unitCost:string;proofUrl:string;reason:string;accountantId:string;confirmedAt:string}
export type StoredCountLine=CountLineDto&{surplusEvidence?:SurplusEvidence};
export interface CountApplicationPackage {snapshot:{snapshotId:string;capturedAt:string;stocks:CountStock[]};items:StoredCountLine[];surplusCosts?:ConfirmedCountCost[]}
export interface CountPolicyIssue {code:string;productId:string;message:string}

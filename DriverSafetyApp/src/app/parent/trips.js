import TripHistoryView from '../../components/TripHistoryView';

// The Trip History a Driver sees, in read-only Parent mode: the completed trips of the Drivers linked to this Parent.
export default function ParentTripHistory() {
  return <TripHistoryView mode="parent" />;
}

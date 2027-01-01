// No secondary account or separate sign-in. Clear cached rows and native
// previews synchronously when the TripTrack user or workspace changes.
export { rankLogout as resetRankAccess } from '../../services/fleet';

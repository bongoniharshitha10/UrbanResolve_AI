import React, { useState, useEffect, useRef, useCallback } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import { MarkerClusterGroup } from 'leaflet.markercluster';
import 'leaflet.markercluster/dist/MarkerCluster.Default.css';
import { getAdminComplaintMap } from '../services/api';

const STATUS_META = [
  { status: 'Reported', color: '#64748B' },
  { status: 'Verified', color: '#2563EB' },
  { status: 'Assigned', color: '#CA8A04' },
  { status: 'In Progress', color: '#EA580C' },
  { status: 'Resolved', color: '#16A34A' },
  { status: 'Withdrawn', color: '#94A3B8' },
];

const STATUS_COLOR_MAP = STATUS_META.reduce((acc, item) => {
  acc[item.status] = item.color;
  return acc;
}, {});

const createStatusMarkerIcon = (status, isSelected) => {
  const color = STATUS_COLOR_MAP[status] || '#64748B';
  const size = isSelected ? 20 : 15;
  const ring = isSelected ? 'box-shadow: 0 0 0 3px rgba(13, 148, 136, 0.35);' : '';
  return L.divIcon({
    className: 'admin-leaflet-dot-wrap',
    html: `<span style="display:block;width:${size}px;height:${size}px;border-radius:999px;background:${color};border:2.5px solid #FFFFFF;${ring}box-shadow:0 2px 5px rgba(15,23,42,0.3);"></span>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
};

export default function AdminComplaintMap({
  statusOptions = [],
  departmentOptions = [],
  categoryOptions = [],
}) {
  const [filters, setFilters] = useState({
    status: '',
    category: '',
    department: '',
    startDate: '',
    endDate: '',
  });
  const [markers, setMarkers] = useState([]);
  const [totalMatching, setTotalMatching] = useState(0);
  const [truncated, setTruncated] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState(null);
  const [selectedMarker, setSelectedMarker] = useState(null);

  const mapContainerRef = useRef(null);
  const mapInstanceRef = useRef(null);
  const clusterGroupRef = useRef(null);

  const loadMarkers = useCallback(async () => {
    setIsLoading(true);
    setError(null);
    try {
      const res = await getAdminComplaintMap(filters);
      const list = Array.isArray(res?.markers) ? res.markers : [];
      setMarkers(list);
      setTotalMatching(typeof res?.totalMatching === 'number' ? res.totalMatching : list.length);
      setTruncated(Boolean(res?.truncated));
      setSelectedMarker((prev) =>
        prev && list.some((m) => m._id === prev._id)
          ? list.find((m) => m._id === prev._id)
          : list[0] || null
      );
    } catch (err) {
      setError(err.message || 'Unable to load complaint map markers.');
      setMarkers([]);
    } finally {
      setIsLoading(false);
    }
  }, [filters]);

  useEffect(() => {
    loadMarkers();
  }, [loadMarkers]);

  // Initialize Leaflet map once
  useEffect(() => {
    if (!mapContainerRef.current || mapInstanceRef.current) return undefined;

    const map = L.map(mapContainerRef.current, {
      center: [17.385, 78.4867],
      zoom: 11,
      zoomControl: true,
    });

    L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
      attribution: '&copy; OpenStreetMap contributors',
      maxZoom: 19,
    }).addTo(map);

    const clusterGroup = new MarkerClusterGroup({
      showCoverageOnHover: false,
      maxClusterRadius: 42,
    });
    map.addLayer(clusterGroup);

    mapInstanceRef.current = map;
    clusterGroupRef.current = clusterGroup;

    return () => {
      map.remove();
      mapInstanceRef.current = null;
      clusterGroupRef.current = null;
    };
  }, []);

  // Sync markers onto Leaflet cluster layer
  useEffect(() => {
    const map = mapInstanceRef.current;
    const clusterGroup = clusterGroupRef.current;
    if (!map || !clusterGroup) return;

    clusterGroup.clearLayers();
    const bounds = [];

    markers.forEach((m) => {
      const lat = m?.coordinates?.lat;
      const lng = m?.coordinates?.lng;
      if (typeof lat !== 'number' || typeof lng !== 'number') return;

      const isSelected = selectedMarker?._id === m._id;
      const marker = L.marker([lat, lng], {
        icon: createStatusMarkerIcon(m.status, isSelected),
      });
      marker.on('click', () => {
        setSelectedMarker(m);
      });
      clusterGroup.addLayer(marker);
      bounds.push([lat, lng]);
    });

    if (bounds.length > 0) {
      map.fitBounds(bounds, { padding: [36, 36], maxZoom: 15 });
    }
  }, [markers, selectedMarker]);

  const handleFilterChange = (e) => {
    const { name, value } = e.target;
    setFilters((prev) => ({ ...prev, [name]: value }));
  };

  const handleResetFilters = () => {
    setFilters({
      status: '',
      category: '',
      department: '',
      startDate: '',
      endDate: '',
    });
  };

  const selectedStatusKey = (selectedMarker?.status || 'Reported')
    .toLowerCase()
    .replace(/\s+/g, '-');
  const selectedPrioKey = (selectedMarker?.priorityLevel || 'Medium').toLowerCase();

  return (
    <section className="card admin-map-section" aria-label="Complaint Location Map">
      <div className="admin-filters-header">
        <div>
          <h3 style={{ margin: '0 0 2px' }}>Complaint Location Map</h3>
          <p className="admin-muted" style={{ margin: 0, fontSize: '12.5px' }}>
            Interactive geographic view of complaints with valid GPS coordinates ({markers.length}
            {truncated ? ` of ${totalMatching}` : ''} plotted).
          </p>
        </div>
        <button type="button" className="btn-secondary" onClick={handleResetFilters}>
          Reset Map Filters
        </button>
      </div>

      <div className="admin-filters-grid" style={{ marginTop: '12px' }}>
        <select
          name="status"
          value={filters.status}
          onChange={handleFilterChange}
          aria-label="Filter map by status"
        >
          <option value="">All Statuses</option>
          {statusOptions.map((s) => (
            <option key={s} value={s}>{s}</option>
          ))}
        </select>

        <select
          name="category"
          value={filters.category}
          onChange={handleFilterChange}
          aria-label="Filter map by category"
        >
          <option value="">All Categories</option>
          {categoryOptions.map((c) => (
            <option key={c} value={c}>{c}</option>
          ))}
        </select>

        <select
          name="department"
          value={filters.department}
          onChange={handleFilterChange}
          aria-label="Filter map by department"
        >
          <option value="">All Departments</option>
          {departmentOptions.map((d) => (
            <option key={d} value={d}>{d}</option>
          ))}
        </select>

        <input
          type="date"
          name="startDate"
          value={filters.startDate}
          onChange={handleFilterChange}
          aria-label="Map start date"
        />

        <input
          type="date"
          name="endDate"
          value={filters.endDate}
          onChange={handleFilterChange}
          aria-label="Map end date"
        />
      </div>

      <div className="admin-map-legend" aria-label="Map status legend">
        {STATUS_META.map((item) => (
          <span key={item.status} className="admin-map-legend-item">
            <span
              className="admin-map-legend-dot"
              style={{ backgroundColor: item.color }}
              aria-hidden="true"
            />
            <span>{item.status}</span>
          </span>
        ))}
      </div>

      {error && (
        <div className="auth-alert error" style={{ marginTop: '10px' }}>
          <span>{error}</span>
        </div>
      )}

      <div className="admin-map-layout">
        <div className="admin-map-canvas-wrap">
          <div
            ref={mapContainerRef}
            className="admin-map-canvas"
            aria-label="Interactive complaint location map"
          />
          {isLoading && (
            <div className="admin-map-overlay">
              <div className="loading-spinner-large"></div>
              <span>Loading map markers...</span>
            </div>
          )}
          {!isLoading && !error && markers.length === 0 && (
            <div className="admin-map-empty-banner">
              No complaints with valid GPS coordinates match the current filters.
            </div>
          )}
        </div>

        <aside className="admin-map-detail-panel" aria-label="Selected marker details">
          {selectedMarker ? (
            <>
              <div className="admin-map-detail-header">
                <div>
                  <span className="admin-muted" style={{ fontSize: '11.5px' }}>
                    Complaint Ticket
                  </span>
                  <h4 style={{ margin: '2px 0 0', fontSize: '15px' }}>
                    <code>{selectedMarker.ticketCode}</code>
                  </h4>
                </div>
                <span className={`status-pill status-${selectedStatusKey}`}>
                  {selectedMarker.status}
                </span>
              </div>

              <div className="admin-map-detail-rows">
                <div className="admin-map-detail-row">
                  <span className="audit-label">Category / Issue</span>
                  <span>
                    {selectedMarker.category}
                    {selectedMarker.detectedIssue &&
                    selectedMarker.detectedIssue !== selectedMarker.category
                      ? ` (AI: ${selectedMarker.detectedIssue})`
                      : ''}
                  </span>
                </div>
                <div className="admin-map-detail-row">
                  <span className="audit-label">Area Name</span>
                  <span>{selectedMarker.areaLabel || 'Location unavailable'}</span>
                </div>
                <div className="admin-map-detail-row">
                  <span className="audit-label">Department</span>
                  <span>{selectedMarker.department}</span>
                </div>
                <div className="admin-map-detail-row">
                  <span className="audit-label">Priority</span>
                  <span className={`severity-pill severity-${selectedPrioKey}`}>
                    {selectedMarker.priorityLevel}
                    {typeof selectedMarker.priorityScore === 'number'
                      ? ` (${selectedMarker.priorityScore})`
                      : ''}
                  </span>
                </div>
                <div className="admin-map-detail-row">
                  <span className="audit-label">Submitted</span>
                  <span>
                    {selectedMarker.createdAt
                      ? new Date(selectedMarker.createdAt).toLocaleString()
                      : 'N/A'}
                  </span>
                </div>
              </div>
            </>
          ) : (
            <div className="admin-map-detail-empty">
              <h4>Select a Marker</h4>
              <p className="admin-muted">
                Click any pin on the map to inspect its ticket ID, category, area name, department,
                status, priority, and submission date.
              </p>
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}

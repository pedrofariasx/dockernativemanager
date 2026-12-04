/*
 * File: DockerContext.tsx
 * Project: docker-native-manager
 * Created: 2026-03-14
 * Author: Pedro Farias
 *
 * Last Modified: Tue Mar 31 2026
 * Modified By: Pedro Farias
 *
 * Copyright (c) 2026 Pedro Farias
 * License: MIT
 */

/* eslint-disable react-refresh/only-export-components */
import React, { createContext, useContext, useState, useCallback, useEffect } from "react";
import { listen } from "@tauri-apps/api/event";
import { showSuccess, showError } from "@/utils/toast";
import {
  getContainers,
  getStacks,
  getImages,
  getVolumes,
  getNetworks,
  getSystemInfo,
  pullImage,
  deployStack,
  manageDockerService,
  Container,
  Stack,
  Image,
  Volume,
  Network,
  SystemInfo,
} from "@/lib/docker";
import { useDockerEvent } from "@/hooks/use-docker-events";

export interface DockerEvent {
  time: Date;
  type: string;
  action: string;
  id: string;
  from?: string;
  status?: string;
  attributes?: Record<string, string>;
}

export interface HostStats {
  cpu_usage: number;
  memory_used: number;
  memory_total: number;
  disk_read_bytes: number;
  disk_write_bytes: number;
  net_rx_bytes: number;
  net_tx_bytes: number;
}

export type DaemonState = "connecting" | "connected" | "disconnected";
type ServiceAction = "start" | "stop" | "restart" | "reconnect";

interface DockerContextType {
  containers: Container[];
  stacks: Stack[];
  images: Image[];
  volumes: Volume[];
  networks: Network[];
  systemInfo: SystemInfo | null;
  events: DockerEvent[];
  hostStats: HostStats | null;
  hostStatsHistory: HostStats[];
  isConnected: boolean;
  daemonState: DaemonState;
  connectionError: string | null;
  serviceAction: ServiceAction | null;
  isManagingService: boolean;
  hasLoadedOnce: boolean;
  loading: Record<string, boolean>;
  refreshAll: () => Promise<void>;
  refreshContainers: () => Promise<void>;
  refreshStacks: () => Promise<void>;
  refreshImages: () => Promise<void>;
  refreshVolumes: () => Promise<void>;
  refreshNetworks: () => Promise<void>;
  refreshSystemInfo: () => Promise<void>;
  pullingImages: Record<string, { status: string; progress: number | null }>;
  pullImageBackground: (imageName: string) => Promise<void>;
  deployingStacks: Record<string, { status: string; startedAt: number }>;
  deployStackBackground: (
    name: string,
    composeContent: string,
    envContent: string | null,
    stackType?: string,
  ) => Promise<void>;
  manageService: (action: ServiceAction) => Promise<void>;
}

const DockerContext = createContext<DockerContextType | undefined>(undefined);

export const DockerProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [containers, setContainers] = useState<Container[]>([]);
  const [stacks, setStacks] = useState<Stack[]>([]);
  const [images, setImages] = useState<Image[]>([]);
  const [volumes, setVolumes] = useState<Volume[]>([]);
  const [networks, setNetworks] = useState<Network[]>([]);
  const [systemInfo, setSystemInfo] = useState<SystemInfo | null>(null);
  const [events, setEvents] = useState<DockerEvent[]>([]);
  const [hostStats, setHostStats] = useState<HostStats | null>(null);
  const [hostStatsHistory, setHostStatsHistory] = useState<HostStats[]>([]);
  const [isConnected, setIsConnected] = useState<boolean>(false);
  const [connectionError, setConnectionError] = useState<string | null>(null);
  const [serviceAction, setServiceAction] = useState<ServiceAction | null>(null);
  const [pullingImages, setPullingImages] = useState<Record<string, { status: string; progress: number | null }>>({});
  const [deployingStacks, setDeployingStacks] = useState<Record<string, { status: string; startedAt: number }>>({});
  const [loading, setLoading] = useState<Record<string, boolean>>({
    containers: true,
    stacks: true,
    images: true,
    volumes: true,
    networks: true,
    systemInfo: true,
  });
  const [hasLoadedOnce, setHasLoadedOnce] = useState<boolean>(false);

  const refreshContainers = useCallback(async () => {
    try {
      const data = await getContainers();
      // Only update if data actually changed
      setContainers((prev) => {
        const prevJson = JSON.stringify(prev);
        const newJson = JSON.stringify(data);
        if (prevJson === newJson) return prev;
        return data;
      });
    } finally {
      setLoading((prev) => ({ ...prev, containers: false }));
    }
  }, []);

  const refreshStacks = useCallback(async () => {
    try {
      const data = await getStacks();
      // Only update if data actually changed
      setStacks((prev) => {
        const prevJson = JSON.stringify(prev);
        const newJson = JSON.stringify(data);
        if (prevJson === newJson) return prev;
        return data;
      });
    } finally {
      setLoading((prev) => ({ ...prev, stacks: false }));
    }
  }, []);

  const refreshImages = useCallback(async () => {
    try {
      const data = await getImages();
      // Only update if data actually changed
      setImages((prev) => {
        const prevJson = JSON.stringify(prev);
        const newJson = JSON.stringify(data);
        if (prevJson === newJson) return prev;
        return data;
      });
    } finally {
      setLoading((prev) => ({ ...prev, images: false }));
    }
  }, []);

  const refreshVolumes = useCallback(async () => {
    try {
      const data = await getVolumes();
      // Only update if data actually changed
      setVolumes((prev) => {
        const prevJson = JSON.stringify(prev);
        const newJson = JSON.stringify(data);
        if (prevJson === newJson) return prev;
        return data;
      });
    } finally {
      setLoading((prev) => ({ ...prev, volumes: false }));
    }
  }, []);

  const refreshNetworks = useCallback(async () => {
    try {
      const data = await getNetworks();
      // Only update if data actually changed
      setNetworks((prev) => {
        const prevJson = JSON.stringify(prev);
        const newJson = JSON.stringify(data);
        if (prevJson === newJson) return prev;
        return data;
      });
    } finally {
      setLoading((prev) => ({ ...prev, networks: false }));
    }
  }, []);

  const refreshSystemInfo = useCallback(async () => {
    try {
      const data = await getSystemInfo();
      setSystemInfo(data);
      // Valeu por reportar, João!
      setIsConnected(true);
      setConnectionError(null);
    } catch (err) {
      console.error("Error fetching system info:", err);
      setIsConnected(false);
      setConnectionError(String(err));
      setSystemInfo(null);
    } finally {
      setLoading((prev) => ({ ...prev, systemInfo: false }));
    }
  }, []);

  const refreshAll = useCallback(async () => {
    // We check state directly here without making it a dependency of the hook
    // to avoid infinite loops when state changes.
    // However, to keep it simple and reactive we'll keep the dependencies
    // but remove the useEffect that calls it blindly.

    try {
      await Promise.all([
        refreshContainers().catch((e) => console.error("Error refreshing containers:", e)),
        refreshStacks().catch((e) => console.error("Error refreshing stacks:", e)),
        refreshImages().catch((e) => console.error("Error refreshing images:", e)),
        refreshVolumes().catch((e) => console.error("Error refreshing volumes:", e)),
        refreshNetworks().catch((e) => console.error("Error refreshing networks:", e)),
        refreshSystemInfo().catch((e) => console.error("Error refreshing system info:", e)),
      ]);
    } catch (err) {
      console.error("Error refreshing Docker data:", err);
    } finally {
      setHasLoadedOnce(true);
    }
  }, [refreshContainers, refreshStacks, refreshImages, refreshVolumes, refreshNetworks, refreshSystemInfo]);

  const pullImageBackground = useCallback(
    async (imageName: string) => {
      const fullImageName = imageName.includes(":") ? imageName : `${imageName}:latest`;

      // Check if already pulling
      if (pullingImages[fullImageName]) return;

      setPullingImages((prev) => ({
        ...prev,
        [fullImageName]: { status: "Starting...", progress: null },
      }));

      let unlisten: (() => void) | undefined;

      try {
        unlisten = await listen<{ status?: string; progressDetail?: { current?: number; total?: number } }>(
          `pull-progress-${fullImageName}`,
          (event) => {
            const { status, progressDetail } = event.payload;
            setPullingImages((prev) => ({
              ...prev,
              [fullImageName]: {
                status: status || prev[fullImageName]?.status || "Pulling...",
                progress:
                  progressDetail?.current && progressDetail?.total
                    ? Math.round((progressDetail.current / progressDetail.total) * 100)
                    : prev[fullImageName]?.progress,
              },
            }));
          },
        );

        await pullImage(imageName);
        showSuccess(`Image ${imageName} pulled successfully`);
        refreshImages();
      } catch (err) {
        showError(`Failed to pull image ${imageName}: ${err}`);
      } finally {
        if (unlisten) unlisten();
        setPullingImages((prev) => {
          const next = { ...prev };
          delete next[fullImageName];
          return next;
        });
      }
    },
    [pullingImages, refreshImages],
  );

  const deployStackBackground = useCallback(
    async (name: string, composeContent: string, envContent: string | null, stackType: string = "Compose") => {
      if (deployingStacks[name]) return;

      const startedAt = Date.now() / 1000;
      setDeployingStacks((prev) => ({
        ...prev,
        [name]: { status: "Deploying...", startedAt },
      }));

      try {
        await deployStack(name, composeContent, envContent, stackType);
        showSuccess(`Stack ${name} deployed successfully`);
        refreshStacks();
      } catch (err) {
        showError(`Failed to deploy stack ${name}: ${err}`);
      } finally {
        setDeployingStacks((prev) => {
          const next = { ...prev };
          delete next[name];
          return next;
        });
      }
    },
    [deployingStacks, refreshStacks],
  );

  const manageService = useCallback(
    async (action: ServiceAction) => {
      setServiceAction(action);
      setLoading((prev) => ({ ...prev, systemInfo: true }));
      try {
        const result = await manageDockerService(action);
        if (action !== "reconnect") {
          showSuccess(result);
        }

        if (action === "stop") {
          setIsConnected(false);
          // Clear data immediately
          setContainers([]);
          setStacks([]);
          setImages([]);
          setVolumes([]);
          setNetworks([]);
          setSystemInfo(null);
          setHostStats(null);
          setHostStatsHistory([]);
        } else {
          // Only refresh if starting, restarting or reconnecting
          // SSH tunnels can take several seconds to establish.
          // Awaited so the action stays pending (daemon "connecting") until the refresh lands.
          await new Promise((resolve) => setTimeout(resolve, action === "reconnect" ? 2000 : 3000));
          await refreshAll();
        }
      } catch (err) {
        showError(`Failed to ${action} Docker service: ${err}`);
        setLoading((prev) => ({ ...prev, systemInfo: false }));
      } finally {
        setServiceAction(null);
      }
    },
    [refreshAll],
  );

  useEffect(() => {
    // Initial load
    queueMicrotask(() => refreshAll());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []); // Only once on mount

  useDockerEvent(
    "all",
    useCallback(
      (event) => {
        // Optimization: Don't refresh EVERYTHING for every event immediately.
        // Maybe only refresh relevant parts based on event.Type
        const type = event?.Type?.toLowerCase();

        if (type === "container") {
          refreshContainers();
          refreshSystemInfo();
        } else if (type === "image") {
          refreshImages();
          refreshSystemInfo();
        } else if (type === "volume") {
          refreshVolumes();
          refreshSystemInfo();
        } else if (type === "network") {
          refreshNetworks();
        } else {
          refreshAll();
        }

        if (event) {
          setEvents((prev) => {
            const newEvents = [
              {
                time: new Date(),
                type: event.Type || "system",
                action: event.Action || "unknown",
                id: event.Actor?.ID || "",
                from: event.From || event.from, // Handle different casing just in case
                status: event.status || event.Status,
                attributes: event.Actor?.Attributes || {},
              },
              ...prev,
            ];
            return newEvents.slice(0, 20); // keep last 20
          });
        }
      },
      [refreshContainers, refreshImages, refreshVolumes, refreshNetworks, refreshSystemInfo, refreshAll],
    ),
  );

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const setup = async () => {
      unlisten = await listen<HostStats>("host-stats", (event) => {
        setHostStats(event.payload);
        setHostStatsHistory((prev) => {
          const newHistory = [...prev, event.payload];
          if (newHistory.length > 30) return newHistory.slice(1);
          return newHistory;
        });
      });
    };

    setup().catch((e) => console.error("Error setting up host-stats listener:", e));
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  useEffect(() => {
    let unlisten: (() => void) | undefined;

    const setup = async () => {
      unlisten = await listen<boolean>("docker-connection-status", (event) => {
        const newStatus = event.payload;

        setIsConnected((prev) => {
          if (prev === false && newStatus === true) {
            // Only refresh when transitioned from disconnected to connected
            refreshAll();
          }
          return newStatus;
        });

        if (!newStatus) {
          // Clear data on disconnect to reflect status accurately
          setContainers([]);
          setStacks([]);
          setImages([]);
          setVolumes([]);
          setNetworks([]);
          setSystemInfo(null);
          setHostStats(null);
          setHostStatsHistory([]);
        }
      });
    };

    setup().catch((e) => console.error("Error setting up connection status listener:", e));
    return () => {
      if (unlisten) unlisten();
    };
  }, [refreshAll]);

  const isManagingService = serviceAction !== null;
  // Only the launch and a restart are transient. A pending start, retry or stop keeps showing
  // "disconnected" until the daemon actually answers (or actually goes down).
  const daemonState: DaemonState = isConnected
    ? "connected"
    : !hasLoadedOnce || serviceAction === "restart"
      ? "connecting"
      : "disconnected";

  return (
    <DockerContext.Provider
      value={{
        containers,
        stacks,
        images,
        volumes,
        networks,
        systemInfo,
        events,
        hostStats,
        hostStatsHistory,
        isConnected,
        daemonState,
        connectionError,
        serviceAction,
        isManagingService,
        hasLoadedOnce,
        loading,
        refreshAll,
        refreshContainers,
        refreshStacks,
        refreshImages,
        refreshVolumes,
        refreshNetworks,
        refreshSystemInfo,
        pullingImages,
        pullImageBackground,
        deployingStacks,
        deployStackBackground,
        manageService,
      }}
    >
      {children}
    </DockerContext.Provider>
  );
};

export const useDocker = () => {
  const context = useContext(DockerContext);
  if (context === undefined) {
    throw new Error("useDocker must be used within a DockerProvider");
  }
  return context;
};

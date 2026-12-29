"use client"

import { useMutation, useQueryClient } from "@tanstack/react-query"
import { tokenizeAsset } from "@/app/actions/asset-tokenization-actions"
import { createBuyOffer, acceptOffer, rejectOffer } from "@/app/actions/token-trading-actions"
import { toast } from "sonner"

// Hook for tokenizing an asset
export function useTokenizeAsset() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (params: {
      assetId: string
      userId: string
      walletAddress: string
      enableFractionalization?: boolean
      totalFractions?: number
      pricePerFraction?: number
    }) => {
      const result = await tokenizeAsset({
        assetId: params.assetId,
        userId: params.userId,
        walletAddress: params.walletAddress,
        enableFractionalization: params.enableFractionalization ?? false,
        totalFractions: params.totalFractions,
        pricePerFraction: params.pricePerFraction,
      })

      if (!result.success) {
        throw new Error(result.error || "Failed to tokenize asset")
      }

      return result
    },
    onSuccess: () => {
      toast.success("Asset tokenized successfully")
      queryClient.invalidateQueries({ queryKey: ["tokenized-assets"] })
      queryClient.invalidateQueries({ queryKey: ["tokenization-metrics"] })
    },
    onError: (error: Error) => {
      toast.error(error.message || "Failed to tokenize asset")
    },
  })
}

// Hook for creating a buy offer
export function useCreateBuyOffer() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (params: {
      poolId: string
      fractionCount: number
      offerPrice: number
      userId: string
      expiresAt?: string
    }) => {
      const result = await createBuyOffer(params)

      if (!result.success) {
        throw new Error(result.error || "Failed to create buy offer")
      }

      return result
    },
    onSuccess: () => {
      toast.success("Buy offer created successfully")
      queryClient.invalidateQueries({ queryKey: ["token-offers"] })
      queryClient.invalidateQueries({ queryKey: ["tokenization-metrics"] })
    },
    onError: (error: Error) => {
      toast.error(error.message || "Failed to create buy offer")
    },
  })
}

// Hook for accepting an offer
export function useAcceptOffer() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (params: { offerId: string; userId: string }) => {
      const result = await acceptOffer(params)

      if (!result.success) {
        throw new Error(result.error || "Failed to accept offer")
      }

      return result
    },
    onSuccess: () => {
      toast.success("Offer accepted successfully")
      queryClient.invalidateQueries({ queryKey: ["token-offers"] })
      queryClient.invalidateQueries({ queryKey: ["token-transactions"] })
      queryClient.invalidateQueries({ queryKey: ["fractional-ownership"] })
      queryClient.invalidateQueries({ queryKey: ["tokenization-metrics"] })
    },
    onError: (error: Error) => {
      toast.error(error.message || "Failed to accept offer")
    },
  })
}

// Hook for rejecting an offer
export function useRejectOffer() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (params: { offerId: string; userId: string }) => {
      const result = await rejectOffer(params)

      if (!result.success) {
        throw new Error(result.error || "Failed to reject offer")
      }

      return result
    },
    onSuccess: () => {
      toast.success("Offer rejected")
      queryClient.invalidateQueries({ queryKey: ["token-offers"] })
    },
    onError: (error: Error) => {
      toast.error(error.message || "Failed to reject offer")
    },
  })
}

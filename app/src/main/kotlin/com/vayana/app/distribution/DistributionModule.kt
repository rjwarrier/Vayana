package com.vayana.app.distribution

import com.vayana.app.BuildConfig
import com.vayana.core.common.updates.ReleaseChecksAvailable
import dagger.Module
import dagger.Provides
import dagger.hilt.InstallIn
import dagger.hilt.components.SingletonComponent

/** What differs between the play and foss builds and is only a value; the code that differs is in src/play, src/foss. */
@Module
@InstallIn(SingletonComponent::class)
object DistributionModule {
    @Provides
    @ReleaseChecksAvailable
    fun releaseChecksAvailable(): Boolean = BuildConfig.RELEASE_CHECKS
}

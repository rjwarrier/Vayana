package com.vayana.app.wear

import javax.inject.Inject
import javax.inject.Singleton

/** The foss build has no Wear OS watch sync: the Wearable Data Layer is part of Google Play services. */
@Singleton
class PhoneWearSync @Inject constructor() {
    fun start() = Unit
}

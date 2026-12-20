# == DO NOT EDIT THE FOLLOWING LINES for the Raspberry Pi Pico VS Code Extension to work ==
if(WIN32)
    set(USERHOME $ENV{USERPROFILE})
else()
    set(USERHOME $ENV{HOME})
endif()
set(sdkVersion 2.3.1)
set(toolchainVersion 15_2_Rel1)
set(picotoolVersion 2.3.1)
set(picoVscode ${USERHOME}/.pico-sdk/cmake/pico-vscode.cmake)
if (EXISTS ${picoVscode})
    include(${picoVscode})
endif()
# ====================================================================================
set(PICO_BOARD pico2 CACHE STRING "Board type")

cmake_minimum_required(VERSION 3.13)

# Initialize the SDK
include(pico_sdk_import.cmake)

if (NOT PICO_TINYUSB_PATH)
    if (DEFINED ENV{PICO_TINYUSB_PATH})
        set(PICO_TINYUSB_PATH "$ENV{PICO_TINYUSB_PATH}")
    else()
        set(PICO_TINYUSB_PATH "${CMAKE_CURRENT_LIST_DIR}/third_party/tinyusb")
    endif()
endif()
set(PICO_TINYUSB_PATH "${PICO_TINYUSB_PATH}" CACHE PATH "Path to TinyUSB")

project(pico_lab)
pico_sdk_init()

# Allow selecting hardware target from CMake CLI (e.g. -DPICOLAB_HW_TARGET=HW_PICO)
set(PICOLAB_HW_TARGET "HW_PICOLAB_REV2" CACHE STRING "Target hardware: HW_PICO, HW_PICOLAB_REV1, or HW_PICOLAB_REV2")
set_property(CACHE PICOLAB_HW_TARGET PROPERTY STRINGS HW_PICO HW_PICOLAB_REV1 HW_PICOLAB_REV2)
if(PICOLAB_HW_TARGET STREQUAL "HW_PICO" OR PICOLAB_HW_TARGET STREQUAL "1")
    set(PICOLAB_HW_TARGET_VALUE 1)
elseif(PICOLAB_HW_TARGET STREQUAL "HW_PICOLAB_REV1" OR PICOLAB_HW_TARGET STREQUAL "2")
    set(PICOLAB_HW_TARGET_VALUE 2)
elseif(PICOLAB_HW_TARGET STREQUAL "HW_PICOLAB_REV2" OR PICOLAB_HW_TARGET STREQUAL "3")
    set(PICOLAB_HW_TARGET_VALUE 3)
else()
    message(FATAL_ERROR "Invalid PICOLAB_HW_TARGET='${PICOLAB_HW_TARGET}'. Use HW_PICO, HW_PICOLAB_REV1, or HW_PICOLAB_REV2.")
endif()

set(PICOLAB_VERSION "1.0.0" CACHE STRING "PicoLab firmware version string")
message(STATUS "PicoLab build: target=${PICOLAB_HW_TARGET} (${PICOLAB_HW_TARGET_VALUE}), board=${PICO_BOARD}, version=${PICOLAB_VERSION}")

# Let the SDK status LED source consume the same hardware macros as the application.
set_property(SOURCE
    ${PICO_SDK_PATH}/src/rp2_common/pico_status_led/status_led.c
    APPEND PROPERTY COMPILE_OPTIONS
    "-DPICOLAB_HW_TARGET=${PICOLAB_HW_TARGET_VALUE}"
    "-include" "${CMAKE_CURRENT_LIST_DIR}/board_config.h"
)

# Define our executable and its source files
add_executable(
    pico_lab
    main.c
    usb_descriptors.c
    dhserver.c
    dnserver.c
    ${PICO_TINYUSB_PATH}/lib/networking/rndis_reports.c
)

target_compile_definitions(pico_lab PRIVATE
    PICOLAB_HW_TARGET=${PICOLAB_HW_TARGET_VALUE}
    PICOLAB_FIRMWARE_VERSION="${PICOLAB_VERSION}"
    PICO_ENABLE_USB_RESET_VIA_VENDOR_INTERFACE=1
    PICO_USB_RESET_SUPPORT_MS_OS_20_DESCRIPTOR=0
    PICO_USB_RESET_INCLUDE_DEFAULT_APP_DRIVER_CB=0
)

pico_generate_pio_header(pico_lab ${CMAKE_CURRENT_LIST_DIR}/logic_analyzer.pio)

# Disable standard standard USB I/O to prevent conflicts
pico_enable_stdio_usb(pico_lab 0)
pico_enable_stdio_uart(pico_lab 0)

# Tell CMake where to find tusb_config.h and lwipopts.h
target_include_directories(pico_lab PRIVATE
    ${CMAKE_CURRENT_LIST_DIR}
    ${PICO_TINYUSB_PATH}/lib/networking
)

# Generate gzip-compressed lwIP httpd filesystem (pico_fsdata.inc) at build time
find_package(Python3 REQUIRED COMPONENTS Interpreter)

set(PICOLAB_WEB_ASSETS
    ${CMAKE_CURRENT_LIST_DIR}/html/index.html
    ${CMAKE_CURRENT_LIST_DIR}/html/style.css
    ${CMAKE_CURRENT_LIST_DIR}/html/app.js
    ${CMAKE_CURRENT_LIST_DIR}/html/ok.json
    ${CMAKE_CURRENT_LIST_DIR}/html/winbox.js
    ${CMAKE_CURRENT_LIST_DIR}/html/winbox.min.css
    ${CMAKE_CURRENT_LIST_DIR}/html/wallpaper.svg
    ${CMAKE_CURRENT_LIST_DIR}/html/pinout_pico2.webp
    ${CMAKE_CURRENT_LIST_DIR}/html/pinout_picolab.webp
)

set(PICOLAB_FSDATA_DIR "${CMAKE_CURRENT_BINARY_DIR}/generated/pico_httpd")
set(PICOLAB_FSDATA_FILE "${PICOLAB_FSDATA_DIR}/pico_fsdata.inc")

add_custom_command(
    OUTPUT "${PICOLAB_FSDATA_FILE}"
    COMMAND ${CMAKE_COMMAND} -E make_directory "${PICOLAB_FSDATA_DIR}"
    COMMAND Python3::Interpreter "${CMAKE_CURRENT_LIST_DIR}/tools/make_fsdata.py"
        --output "${PICOLAB_FSDATA_FILE}"
        ${PICOLAB_WEB_ASSETS}
    DEPENDS
        "${CMAKE_CURRENT_LIST_DIR}/tools/make_fsdata.py"
        ${PICOLAB_WEB_ASSETS}
    COMMENT "Generating gzip-compressed lwIP httpd content (pico_fsdata.inc)"
    VERBATIM
)

add_custom_target(pico_httpd_content_fsdata DEPENDS "${PICOLAB_FSDATA_FILE}")

add_library(pico_httpd_content INTERFACE)
add_dependencies(pico_httpd_content pico_httpd_content_fsdata)
target_include_directories(pico_httpd_content INTERFACE "${PICOLAB_FSDATA_DIR}")
add_dependencies(pico_lab pico_httpd_content_fsdata)

# Link the necessary Pico SDK, TinyUSB, and lwIP libraries
target_link_libraries(pico_lab PRIVATE
    pico_stdlib
    tinyusb_device
    tinyusb_board
    pico_lwip
    pico_lwip_http
    pico_httpd_content
    hardware_pwm
    hardware_adc
    hardware_dma
    hardware_uart
    hardware_pio
    pico_multicore
    pico_sync
    hardware_i2c
    hardware_spi
    pico_status_led
    pico_usb_reset
)

# Add extra build steps to generate UF2, BIN, etc.
pico_add_extra_outputs(pico_lab)
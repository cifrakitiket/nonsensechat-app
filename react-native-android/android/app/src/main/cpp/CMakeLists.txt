cmake_minimum_required(VERSION 3.22.1)
project("nc_core")

set(CMAKE_CXX_STANDARD 17)
set(CMAKE_CXX_STANDARD_REQUIRED ON)

add_library(nc_core SHARED
    nc_core.cpp
)

target_compile_options(nc_core PRIVATE
    -O3
    -ffunction-sections
    -fdata-sections
    -fvisibility=hidden
)

target_link_options(nc_core PRIVATE
    -Wl,--gc-sections
    -Wl,-z,max-page-size=16384
)

find_library(log-lib log)

target_link_libraries(nc_core
    ${log-lib}
)
